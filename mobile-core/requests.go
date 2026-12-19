package mobilecore

import (
	"context"
	"encoding/json"
	"net"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
	"unicode/utf8"

	"github.com/metacubex/mihomo/component/resolver"
	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/tunnel/statistic"
	"github.com/miekg/dns"
)

const requestLimit = 300

// Keep only presentation fields. Never retain a tracker, metadata, raw DNS
// packet, DNS text record, URL, or the underlying dial/resolver error.
type requestEntry struct {
	owner           *atomic.Int64
	ID              string   `json:"id"`
	Time            int64    `json:"time"`
	Host            string   `json:"host"`
	UID             int64    `json:"uid,omitempty"`
	OwnerPending    bool     `json:"ownerPending,omitempty"`
	Status          string   `json:"status"`
	Network         string   `json:"network,omitempty"`
	Source          string   `json:"source,omitempty"`
	Destination     string   `json:"destination,omitempty"`
	DestinationPort uint16   `json:"destinationPort,omitempty"`
	AttemptDuration *int64   `json:"attemptDuration,omitempty"`
	Initiator       string   `json:"initiator,omitempty"`
	Rule            string   `json:"rule,omitempty"`
	Chains          []string `json:"chains,omitempty"`
	Upload          int64    `json:"upload,omitempty"`
	Download        int64    `json:"download,omitempty"`
	Duration        int64    `json:"duration"`
	QueryType       string   `json:"queryType,omitempty"`
	Answers         []string `json:"answers,omitempty"`
	FakeIP          string   `json:"fakeIp,omitempty"`
	Aliases         []string `json:"aliases,omitempty"`
	Lookup          string   `json:"lookup,omitempty"`
	question        dns.Question
	sampleStart     time.Time
}

type requestSnapshot struct {
	Running     bool             `json:"running"`
	Revision    int64            `json:"revision"`
	NormalCount int              `json:"normalCount"`
	DNSCount    int              `json:"dnsCount"`
	Items       *[]*requestEntry `json:"items,omitempty"`
}

// Slots are immutable once published. Encoding a snapshot doesn't block the
// VPN, even if a connection closes while the JSON encoder is reading it.
type requestRing struct {
	slots    [requestLimit]*requestEntry
	next     int
	size     int
	revision int64
	since    time.Time
}

var history struct {
	sync.Mutex
	running bool
	normal  requestRing
	dns     requestRing
	lookups *dnsLookups
}

func (r *requestRing) clear() {
	*r = requestRing{revision: r.revision + 1, since: time.Now()}
}

func resetHistory(running bool) {
	history.Lock()
	previous := history.lookups
	history.lookups = nil
	if r, ok := resolver.DefaultResolver.(logResolver); running && ok && resolver.FakeIPEnabled() {
		history.lookups = newDNSLookups(r)
	}
	history.running = running
	history.normal.clear()
	history.dns.clear()
	history.Unlock()
	// Drain jobs before the active profile's resolver and sockets are released.
	if previous != nil {
		previous.cancel()
		previous.workers.Wait()
	}
}

// The cutoff also covers in-flight DNS lookups and dials that started before
// the user cleared a list or disconnected.
func (r *requestRing) add(start time.Time, entry *requestEntry) int {
	history.Lock()
	defer history.Unlock()
	if !history.running || start.Before(r.since) {
		return -1
	}
	r.revision++
	if entry.ID == "" {
		entry.ID = strconv.FormatInt(r.revision, 10)
	}
	entry.updateOwner()
	if entry.Lookup == "pending" {
		if history.lookups == nil {
			entry.Lookup = "failed"
		} else {
			entry.sampleStart = start
		}
	}
	slot := r.next
	r.slots[slot] = entry
	r.next = (slot + 1) % requestLimit
	r.size = min(r.size+1, requestLimit)
	if entry.Lookup == "pending" {
		history.lookups.schedule(r)
	}
	return slot
}

// Each result cell belongs to this socket lookup only. Zero means the Android
// callback is still pending, while a negative value is a final miss.
func (e *requestEntry) updateOwner() {
	if e.owner == nil {
		return
	}
	uid := e.owner.Load()
	e.OwnerPending = uid == 0
	if !e.OwnerPending {
		e.UID, e.owner = max(uid, 0), nil
	}
}

// Merge late owner results only when reading this list. Clearing history or
// reusing a slot discards its result cell, even while the OS call is in flight.
func (r *requestRing) refresh() {
	for i, e := range r.slots[:r.size] {
		if e.owner != nil && e.owner.Load() != 0 {
			updated := *e
			updated.updateOwner()
			e = &updated
			r.slots[i] = e
			r.revision++
		}
		// The relay completion hook supplies final totals after tracker removal.
		if e.Status != "active" {
			continue
		}
		t := statistic.DefaultManager.Get(e.ID)
		if t == nil {
			continue
		}
		info := t.Info()
		up, down := info.UploadTotal.Load(), info.DownloadTotal.Load()
		if up != e.Upload || down != e.Download {
			updated := *e
			updated.Upload, updated.Download = up, down
			r.slots[i] = &updated
			r.revision++
		}
	}
}

// RequestLog reads one newest-first list. A matching nonzero revision elides
// the array while counts for both tabs and the current session remain available.
func RequestLog(kind string, revision int64) string {
	history.Lock()
	r := &history.normal
	if kind == "dns" {
		r = &history.dns
	} else if kind != "normal" {
		history.Unlock()
		return `{"running":false,"revision":0,"normalCount":0,"dnsCount":0,"items":[]}`
	}
	r.refresh()
	snapshot := requestSnapshot{Running: history.running, Revision: r.revision,
		NormalCount: history.normal.size, DNSCount: history.dns.size}
	if revision == 0 || revision != r.revision {
		items := make([]*requestEntry, r.size)
		for i := range items {
			items[i] = r.slots[(r.next-1-i+requestLimit)%requestLimit]
		}
		snapshot.Items = &items
	}
	history.Unlock()
	data, _ := json.Marshal(snapshot)
	return string(data)
}

// ClearRequestLog forgets one kind of request without touching the network.
func ClearRequestLog(kind string) {
	history.Lock()
	defer history.Unlock()
	switch kind {
	case "normal":
		history.normal.clear()
	case "dns":
		history.dns.clear()
		if history.lookups != nil {
			history.lookups.reset()
		}
	}
}

// CloseRequest targets an active tracker from the current visible history. A
// delayed tap on an evicted entry must not affect a later session or another
// request to the same destination. Close outside the history lock because
// the relay's completion hook updates the same ring.
func CloseRequest(id string, startedAt int64) bool {
	if id == "" || startedAt <= 0 {
		return false
	}
	var tracker statistic.Tracker
	history.Lock()
	if history.running {
		for _, row := range history.normal.slots[:history.normal.size] {
			if row.ID == id && row.Time == startedAt && row.Status == "active" {
				tracker = statistic.DefaultManager.Get(id)
				break
			}
		}
	}
	history.Unlock()
	return tracker != nil && tracker.Close() == nil
}

// Bound user-controlled profile labels, rule payloads and DNS names. Avoid
// retaining a backing string containing a whole config or a subscription URL.
func logLabel(s string) string {
	if len(s) > 255 {
		s = s[:255]
		for !utf8.ValidString(s) && len(s) > 0 {
			s = s[:len(s)-1]
		}
	}
	if strings.Contains(s, "://") {
		return "…"
	}
	return strings.Clone(s)
}

func observeRequest(start time.Time, owner *atomic.Int64, m *C.Metadata, rule C.Rule, proxy C.Proxy, tracker statistic.Tracker) func() {
	if m.Type != C.TUN && m.Type != C.HTTP && m.Type != C.HTTPS {
		return func() {}
	}
	host := strings.TrimSuffix(m.RuleHost(), ".")
	if host == "" && m.DstIP.IsValid() {
		host = m.DstIP.String()
	}
	e := &requestEntry{Time: start.UnixMilli(), Host: logLabel(host), owner: owner, Network: strings.ToUpper(m.NetWork.String())}
	e.DestinationPort = m.DstPort
	if m.SourceValid() {
		e.Source = m.SourceAddress()
	}
	if m.Resolved() {
		e.Destination = m.AddrPort().String()
	} else if e.Host != "" {
		e.Destination = net.JoinHostPort(e.Host, strconv.Itoa(int(m.DstPort)))
	}
	if rule != nil {
		e.Rule = rule.RuleType().String()
		if payload := rule.Payload(); payload != "" {
			e.Rule += " (" + logLabel(payload) + ")"
		}
	}
	if tracker == nil {
		e.Status, e.Duration = "failed", time.Since(start).Milliseconds()
		e.AttemptDuration = &e.Duration
		if proxy != nil {
			e.Chains = []string{logLabel(proxy.Name())}
		}
		history.normal.add(start, e)
		return nil
	}

	id := tracker.ID()
	info := tracker.Info()
	e.ID, e.Status = id, "active"
	// Mihomo appends each wrapping group after the outbound node.
	for i := len(info.Chain) - 1; i >= 0 && len(e.Chains) < 16; i-- {
		e.Chains = append(e.Chains, logLabel(info.Chain[i]))
	}
	slot := history.normal.add(start, e)
	return func() {
		if slot < 0 {
			return
		}
		history.Lock()
		defer history.Unlock()
		r := &history.normal
		current := r.slots[slot]
		if current == nil || current.ID != id {
			return // cleared, replaced or evicted
		}
		closed := *current
		closed.Status, closed.Duration = "closed", time.Since(start).Milliseconds()
		closed.Upload, closed.Download = info.UploadTotal.Load(), info.DownloadTotal.Load()
		r.slots[slot] = &closed
		r.revision++
	}
}

// Both TCP and UDP TUN DNS relays pass through this service, including
// cached and hosts answers. Internal bootstrap/health-check DNS does not.
type requestDNS struct{ resolver.Service }

func (s requestDNS) ServeMsg(ctx context.Context, msg *dns.Msg) (*dns.Msg, error) {
	if len(msg.Question) == 0 {
		return s.Service.ServeMsg(ctx, msg)
	}
	q := msg.Question[0]
	start := time.Now()
	// Run Android's ownership check alongside DNS resolution. For fast local
	// answers the client may close its UDP socket as soon as we send the
	// response, after which Android no longer has a UID for that tuple.
	var owner *atomic.Int64
	var done chan struct{}
	flow, hasFlow := ctx.Value(dnsFlowKey{}).(ownerFlow)
	if hasFlow {
		done = make(chan struct{})
		owner = flow.lookup(done)
	}
	trace := &dnsTrace{Context: ctx}
	reply, err := s.Service.ServeMsg(trace, msg)
	entry := &requestEntry{
		Time: start.UnixMilli(), Host: logLabel(strings.TrimSuffix(q.Name, ".")), owner: owner,
		QueryType: dns.Type(q.Qtype).String(), Duration: time.Since(start).Milliseconds(),
		Status: "SERVFAIL",
	}
	if hasFlow {
		entry.Initiator = "app"
		if flow.local.IsValid() {
			entry.Source = flow.local.String()
		}
		if flow.remote.IsValid() {
			entry.Destination = flow.remote.String()
		}
		switch flow.protocol {
		case syscall.IPPROTO_TCP:
			entry.Network = "TCP"
		case syscall.IPPROTO_UDP:
			entry.Network = "UDP"
		}
	}
	if err == nil && reply != nil {
		entry.Status = dns.RcodeToString[reply.Rcode]
		if entry.Status == "" {
			entry.Status = "RCODE" + strconv.Itoa(reply.Rcode)
		}
		if trace.fake && reply.Rcode == dns.RcodeSuccess {
			entry.recordFakeAnswer(q, reply)
		} else {
			for _, rr := range reply.Answer {
				switch v := rr.(type) {
				case *dns.A:
					entry.Answers = append(entry.Answers, v.A.String())
				case *dns.AAAA:
					entry.Answers = append(entry.Answers, v.AAAA.String())
				case *dns.CNAME:
					entry.Answers = append(entry.Answers, logLabel(strings.TrimSuffix(v.Target, ".")))
				}
				if len(entry.Answers) >= 16 {
					break
				}
			}
		}
	}
	// Only a DNS relay goroutine can wait here. Bound the entire window
	// from query arrival, including time already spent resolving it. Slow
	// system calls can still fill this exact record after the deadline.
	if left := 5*time.Millisecond - time.Since(start); owner != nil && left > 0 {
		select {
		case <-done:
		case <-ctx.Done():
		case <-time.After(left):
		}
	}
	history.dns.add(start, entry)
	return reply, err
}
