package mobilecore

import (
	"encoding/json"
	"errors"
	"time"
)

// One opt-in plan per live session. Never persisted or accepted from YAML.
// Service owners decide when to disconnect so the OS proxy can be restored.
type sessionLimit struct {
	deadline int64
	cap      int64
	origin   int64
}
type limitQuery struct {
	Session, Operation string
	Minutes, MiB       int64
}
type limitReply struct {
	Session   string `json:"session"`
	Active    bool   `json:"active"`
	Deadline  int64  `json:"deadline"`
	Remaining int64  `json:"remaining"`
	Cap       int64  `json:"cap"`
	Used      int64  `json:"used"`
	Due       string `json:"due,omitempty"`
}

var errLimit = errors.New("自动断开设置无效或连接已改变")

const maxLimitBytes int64 = 1 << 40
const maxDuration int64 = 24 * 60 * 60 * 1000

func (m *meter) limitState(now int64, c counter) limitReply {
	result := limitReply{Session: m.session}
	p := m.limit
	if p == nil {
		return result
	}
	result.Active = true
	result.Deadline = p.deadline
	result.Remaining = max(0, p.deadline-now)
	result.Cap = p.cap
	if p.cap != 0 {
		result.Used = max(0, c.Up+c.Down-p.origin)
	}
	if p.deadline > 0 && now >= p.deadline {
		result.Due = "time"
	} else if p.cap > 0 && result.Used >= p.cap {
		result.Due = "volume"
	}
	return result
}

func (m *meter) changeLimits(q limitQuery, now int64, c counter) (limitReply, error) {
	if q.Operation != "read" && q.Session != m.session {
		return limitReply{}, errLimit
	}
	switch q.Operation {
	case "read":
	case "cancel":
		m.limit = nil
	case "arm", "extend":
		if q.Minutes < 0 || q.Minutes > 1440 || q.MiB < 0 || q.MiB > 1048576 || q.Minutes+q.MiB == 0 {
			return limitReply{}, errLimit
		}
		p := sessionLimit{origin: c.Up + c.Down}
		if q.Operation == "extend" {
			if m.limit == nil || m.limitState(now, c).Due != "" || q.Minutes != 0 && m.limit.deadline == 0 || q.MiB != 0 && m.limit.cap == 0 {
				return limitReply{}, errLimit
			}
			p = *m.limit
		}
		if q.Minutes > 0 {
			if p.deadline == 0 {
				p.deadline = now
			}
			p.deadline += q.Minutes * 60000
		}
		p.cap += q.MiB << 20
		if p.deadline > now+maxDuration || p.cap > maxLimitBytes {
			return limitReply{}, errLimit
		}
		m.limit = &p
	default:
		return limitReply{}, errLimit
	}
	return m.limitState(now, c), nil
}

func SessionLimits(query string) (string, error) {
	var q limitQuery
	if len(query) > 512 || json.Unmarshal([]byte(query), &q) != nil {
		return "", errLimit
	}
	window.Lock()
	defer window.Unlock()
	m := window.live
	if m == nil {
		return "", errStopped
	}
	now := time.Now()
	reply, err := m.changeLimits(q, now.UnixMilli(), m.current(now))
	if err != nil {
		return "", err
	}
	body, err := json.Marshal(reply)
	return string(body), err
}

func DueLimit() string {
	window.Lock()
	defer window.Unlock()
	if m := window.live; m != nil && m.limit != nil {
		now := time.Now()
		return m.limitState(now.UnixMilli(), m.current(now)).Due
	}
	return ""
}
