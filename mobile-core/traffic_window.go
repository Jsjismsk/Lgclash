package mobilecore

import (
	"encoding/json"
	"errors"
	"strconv"
	"sync"
	"time"

	"github.com/metacubex/mihomo/tunnel/statistic"
)

// A fixed memory window, shared by desktop and mobile. No connection
// metadata, profile name, domain or application UID is recorded.
const maxCounters = 602

type counter struct {
	Time int64 `json:"time"`
	Down int64 `json:"down"`
	Up   int64 `json:"up"`
}
type meter struct {
	start      time.Time
	session    string
	ring       [maxCounters]counter
	size, next int
	mark       *counter
	limit      *sessionLimit
}
type meterView struct {
	Session string    `json:"session"`
	Samples []counter `json:"samples"`
	Mark    *counter  `json:"mark,omitempty"`
}
type windowRequest struct {
	Operation string
	Session   string
	After     int64
}

var window struct {
	sync.Mutex
	live *meter
	done chan struct{}
}

func newMeter(t time.Time) *meter {
	return &meter{start: t, session: strconv.FormatInt(t.UnixNano(), 10)}
}
func (m *meter) current(t time.Time) counter {
	up, down := statistic.DefaultManager.Total()
	return counter{m.start.UnixMilli() + t.Sub(m.start).Milliseconds(), down, up}
}
func (m *meter) add(c counter) {
	if m.size > 0 {
		last := m.ring[(m.next+maxCounters-1)%maxCounters]
		if c.Time <= last.Time {
			return
		}
		if c.Down < last.Down || c.Up < last.Up {
			m.next = 0
			m.size = 0
			m.mark = nil
		}
	}
	m.ring[m.next] = c
	m.next = (m.next + 1) % maxCounters
	m.size = min(maxCounters, m.size+1)
}
func (m *meter) read(q windowRequest) meterView {
	result := meterView{Session: m.session, Mark: m.mark, Samples: []counter{}}
	if q.Session != m.session {
		q.After = 0
	}
	for i := 0; i < m.size; i++ {
		point := m.ring[(m.next-m.size+i+maxCounters)%maxCounters]
		if point.Time > q.After {
			result.Samples = append(result.Samples, point)
		}
	}
	return result
}

func BeginTrafficWindow() {
	window.Lock()
	defer window.Unlock()
	if window.done != nil {
		close(window.done)
	}
	m := newMeter(time.Now())
	m.add(m.current(m.start))
	done := make(chan struct{})
	window.live = m
	window.done = done
	go func() {
		ticker := time.NewTicker(time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-done:
				return
			case <-ticker.C:
				window.Lock()
				if window.live != m {
					window.Unlock()
					return
				}
				m.add(m.current(time.Now()))
				window.Unlock()
			}
		}
	}()
}
func EndTrafficWindow() {
	window.Lock()
	defer window.Unlock()
	if window.done != nil {
		close(window.done)
	}
	window.done = nil
	window.live = nil
}
func TrafficWindow(query string) (string, error) {
	var q windowRequest
	failure := errors.New("无法读取流量窗口，请刷新后重试")
	if len(query) > 256 || json.Unmarshal([]byte(query), &q) != nil || q.After < 0 {
		return "", failure
	}
	window.Lock()
	defer window.Unlock()
	m := window.live
	if m == nil {
		return "", errStopped
	}
	if q.Operation != "read" && q.Session != m.session {
		return "", failure
	}
	switch q.Operation {
	case "read":
	case "mark":
		point := m.current(time.Now())
		m.mark = &point
	case "clear":
		m.mark = nil
	default:
		return "", failure
	}
	encoded, err := json.Marshal(m.read(q))
	return string(encoded), err
}
