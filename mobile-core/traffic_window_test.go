package mobilecore

import (
	"encoding/json"
	"fmt"
	"sync"
	"testing"
	"time"
)

func TestMeterRetention(t *testing.T) {
	m := newMeter(time.Unix(1700000000, 0))
	for i := 1; i <= 1300; i++ {
		m.add(counter{int64(i), int64(i * 10), int64(i * 20)})
	}
	full := m.read(windowRequest{})
	if len(full.Samples) != maxCounters || full.Samples[0].Time != 699 || full.Samples[maxCounters-1].Time != 1300 {
		t.Fatal("ring order")
	}
	if len(m.read(windowRequest{Session: m.session, After: 1296}).Samples) != 4 || len(m.read(windowRequest{Session: "old", After: 1296}).Samples) != maxCounters {
		t.Fatal("session cursor")
	}
	m.mark = &counter{Time: 1200}
	m.add(counter{1301, 5, 8})
	if m.size != 1 || m.mark != nil {
		t.Fatal("counter reset must end prior intervals")
	}
}

func TestTrafficWindowSessions(t *testing.T) {
	BeginTrafficWindow()
	defer EndTrafficWindow()
	var snapshot meterView
	read := func(action string, session string) {
		t.Helper()
		data, err := TrafficWindow(fmt.Sprintf(`{"operation":"%s","session":"%s"}`, action, session))
		snapshot = meterView{}
		if err != nil || json.Unmarshal([]byte(data), &snapshot) != nil {
			t.Fatalf("meter: %v", err)
		}
	}
	read("read", "")
	id := snapshot.Session
	if len(snapshot.Samples) != 1 || id == "" {
		t.Fatal("missing starting counters")
	}
	read("mark", id)
	if snapshot.Mark == nil {
		t.Fatal("marker missing")
	}
	read("clear", id)
	if snapshot.Mark != nil {
		t.Fatal("marker survived")
	}
	BeginTrafficWindow()
	if _, err := TrafficWindow(fmt.Sprintf(`{"operation":"mark","session":"%s"}`, id)); err == nil {
		t.Fatal("stale request mutated new session")
	}
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Go(func() {
			for i := 0; i < 80; i++ {
				_, _ = TrafficWindow(`{"operation":"read"}`)
			}
		})
	}
	EndTrafficWindow()
	wg.Wait()
	if _, err := TrafficWindow(`{"operation":"read"}`); err == nil {
		t.Fatal("stopped session data still available")
	}
}
