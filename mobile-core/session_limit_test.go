package mobilecore

import (
	"testing"
	"time"
)

func TestLimitDurationQuotaAndExtension(t *testing.T) {
	m := newMeter(time.Now())
	const now int64 = 1700000000000
	before := counter{Up: 10 << 20, Down: 40 << 20}
	arm := limitQuery{Session: m.session, Operation: "arm", Minutes: 30, MiB: 60}
	state, err := m.changeLimits(arm, now, before)
	if err != nil || !state.Active || state.Remaining != 1800000 || state.Used != 0 {
		t.Fatal("wrong baseline", state, err)
	}
	moved := counter{Up: 20 << 20, Down: 80 << 20}
	extension := limitQuery{Session: m.session, Operation: "extend", Minutes: 15, MiB: 20}
	state, err = m.changeLimits(extension, now+60000, moved)
	if err != nil || state.Remaining != 44*60000 || state.Used != 50<<20 || state.Cap != 80<<20 {
		t.Fatal("extending reset usage", state, err)
	}
	if m.limitState(now+60000, counter{Up: 100 << 20, Down: 30 << 20}).Due != "volume" {
		t.Fatal("missed byte cutoff")
	}
	if m.limitState(now+45*60000, moved).Due != "time" {
		t.Fatal("missed expiry")
	}
	if _, err = m.changeLimits(extension, now+46*60000, moved); err == nil {
		t.Fatal("revived expired plan")
	}
	state, err = m.changeLimits(limitQuery{Session: m.session, Operation: "cancel"}, now+60001, moved)
	if err != nil || state.Active || state.Cap != 0 || state.Deadline != 0 {
		t.Fatal("cancel failed")
	}
}

func TestLimitValidationAndIsolation(t *testing.T) {
	m := newMeter(time.Now())
	for _, op := range []limitQuery{
		{Session: "other", Operation: "arm", Minutes: 1}, {Session: m.session, Operation: "arm"},
		{Session: m.session, Operation: "arm", Minutes: 1441}, {Session: m.session, Operation: "arm", MiB: -1},
		{Session: m.session, Operation: "arm", MiB: 1048577}, {Session: m.session, Operation: "extend", MiB: 12},
	} {
		if _, err := m.changeLimits(op, 1000, counter{}); err == nil || m.limit != nil {
			t.Fatalf("accepted invalid change %+v", op)
		}
	}
	before, err := m.changeLimits(limitQuery{Session: m.session, Operation: "arm", MiB: 1}, 1000, counter{})
	if err != nil || before.Deadline != 0 || m.limitState(1000000000, counter{Up: 20}).Due != "" {
		t.Fatal("volume-only expired by time")
	}
	if _, err := m.changeLimits(limitQuery{Session: m.session, Operation: "extend", Minutes: 1}, 2000, counter{}); err == nil {
		t.Fatal("extended missing condition")
	}
	if state := m.limitState(1000, counter{}); state != before {
		t.Fatal("invalid edit mutated plan")
	}
}
