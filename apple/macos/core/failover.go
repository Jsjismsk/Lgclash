package main

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/netip"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/metacubex/mihomo/adapter"
	"github.com/metacubex/mihomo/adapter/outboundgroup"
	"github.com/metacubex/mihomo/common/callback"
	N "github.com/metacubex/mihomo/common/net"
	C "github.com/metacubex/mihomo/constant"
)

// Observe actual TCP dials at the selector, not formatted log messages. This
// also handles GLOBAL -> policy group and rules matching a non-ASCII name.
// Only select groups participate. Mihomo owns fallback, url-test, relay and
// load-balance policies, including their health checks.
type selectorSet struct {
	mu     sync.Mutex
	groups map[string]*monitoredSelector
}

func watchSelectors(proxies map[string]C.Proxy) *selectorSet {
	set := &selectorSet{groups: make(map[string]*monitoredSelector)}
	for name, node := range proxies {
		proxy, ok := node.(*adapter.Proxy)
		if !ok {
			continue
		}
		selector, ok := proxy.Adapter().(*outboundgroup.Selector)
		if !ok {
			continue
		}
		group := &monitoredSelector{Selector: selector, current: selector}
		// Install before ApplyConfig publishes proxies. Nested groups already
		// refer to the same adapter.Proxy, so keep that object's identity.
		proxy.ProxyAdapter = group
		set.groups[name] = group
	}
	return set
}

// Activate only after restoring saved selections and testing startup routes.
func (s *selectorSet) activate(automatic, opted string) {
	if group := s.groups[automatic]; group != nil {
		group.mu.Lock()
		group.automatic = true
		group.mu.Unlock()
	}
	if !s.configure(opted) {
		// A subscription refresh can remove or change the opted-in group.
		s.configure("")
	}
}

func (s *selectorSet) configure(group string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if group != "" {
		g := s.groups[group]
		if g == nil || g.Hidden() {
			return false
		}
		count := 0
		for _, node := range g.Proxies() {
			if isEndpoint(node) {
				count++
			}
			if count >= 2 {
				break
			}
		}
		if count < 2 {
			return false
		}
	}
	for name, g := range s.groups {
		g.mu.Lock()
		g.opted = name == group && group != ""
		g.window = nil
		if g.opted || group == "" && g.automatic {
			g.window = new(dialFailures)
		}
		g.mu.Unlock()
	}
	return true
}

// The upstream selector stores its selection as an ordinary string. Publish
// immutable snapshots so a slow dial never blocks the picker or races Set.
type monitoredSelector struct {
	*outboundgroup.Selector
	mu               sync.Mutex
	current          *outboundgroup.Selector
	automatic, opted bool
	window           *dialFailures
}

func (s *monitoredSelector) snapshot() *outboundgroup.Selector {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.current
}

func (s *monitoredSelector) Now() string                     { return s.snapshot().Now() }
func (s *monitoredSelector) MarshalJSON() ([]byte, error)    { return s.snapshot().MarshalJSON() }
func (s *monitoredSelector) SupportUDP() bool                { return s.snapshot().SupportUDP() }
func (s *monitoredSelector) IsL3Protocol(m *C.Metadata) bool { return s.snapshot().IsL3Protocol(m) }
func (s *monitoredSelector) Unwrap(m *C.Metadata, touch bool) C.Proxy {
	return s.snapshot().Unwrap(m, touch)
}
func (s *monitoredSelector) ListenPacketContext(ctx context.Context, m *C.Metadata) (C.PacketConn, error) {
	return s.snapshot().ListenPacketContext(ctx, m)
}

func (s *monitoredSelector) Set(name string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	next := *s.current
	if err := next.Set(name); err != nil {
		return err
	}
	s.pin(&next)
	return nil
}

func (s *monitoredSelector) ForceSet(name string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	next := *s.current
	next.ForceSet(name)
	s.pin(&next)
}

// A manual selection always replaces any in-flight decision. A user who
// explicitly enabled recovery for this group keeps that option until reset.
func (s *monitoredSelector) pin(next *outboundgroup.Selector) {
	s.current, s.automatic, s.window = next, false, nil
	if s.opted {
		s.window = new(dialFailures)
	}
}

type dialFailures struct {
	first   time.Time
	source  netip.AddrPort
	armed   bool
	cursor  int
	nextTry time.Time
}

func transportFailure(err error) bool {
	if errors.Is(err, context.Canceled) {
		return false
	}
	var timeout net.Error
	return errors.As(err, &timeout) && timeout.Timeout() ||
		errors.Is(err, syscall.ECONNREFUSED) || errors.Is(err, syscall.ECONNRESET) ||
		errors.Is(err, syscall.EHOSTUNREACH) || errors.Is(err, syscall.ENETUNREACH)
}

func (f *dialFailures) record(source netip.AddrPort, err error, now time.Time) {
	if err == nil {
		f.first, f.armed = time.Time{}, false
		return
	}
	if !transportFailure(err) {
		return
	}
	// Mihomo can retry one incoming connection ten times. Require failures
	// from two independent streams before trying a different outbound.
	if now.Sub(f.first) > 20*time.Second {
		f.first, f.source, f.armed = now, source, false
	} else if f.source != source {
		f.armed = true
	}
}

func (f *dialFailures) alternative(group *outboundgroup.Selector, current C.Proxy, now time.Time) C.Proxy {
	if !f.armed || now.Before(f.nextTry) || now.Sub(f.first) > 20*time.Second {
		return nil
	}
	// One real dial at a time, even in a burst of retries. There are no
	// periodic probes, duplicate application requests or direct fallbacks.
	f.nextTry = now.Add(C.DefaultTCPTimeout)
	members := group.Proxies()
	requireUDP := group.SupportUDP()
	for range members {
		f.cursor %= len(members)
		candidate := members[f.cursor]
		f.cursor++
		if isEndpoint(candidate) && candidate.Name() != current.Name() &&
			(!requireUDP || candidate.SupportUDP()) {
			return candidate
		}
	}
	return nil
}

// In the pinned Mihomo version, all special actions and policy groups come
// before the first real outbound (Shadowsocks). Check type, not node name.
func isEndpoint(node C.Proxy) bool { return node != nil && node.Type() >= C.Shadowsocks }

func reportFailover(group, from, to string, success bool) {
	kind, level, message := "log", "warning", "[TCP] Failover failed"
	if success {
		kind, level, message = "failover", "info", "[TCP] Failover"
	}
	// As with the normal Mihomo log stream, never expose subscription URLs.
	if !strings.Contains(group+from+to, "://") {
		message += fmt.Sprintf(" %q: %q → %q", group, from, to)
	}
	emit(event{Kind: kind, Level: level, Time: time.Now().UnixMilli(), Message: message})
}

func (s *monitoredSelector) DialContext(ctx context.Context, m *C.Metadata) (C.Conn, error) {
	s.mu.Lock()
	selected, window := s.current, s.window
	s.mu.Unlock()
	// Health checks and controller latency requests have no inbound source.
	if window == nil || m.NetWork != C.TCP || m.SrcPort == 0 || m.Type == C.INNER || m.SpecialProxy != "" {
		return selected.DialContext(ctx, m)
	}
	original := selected.Unwrap(m, false)
	if !isEndpoint(original) {
		return selected.DialContext(ctx, m)
	}
	selected.Touch()
	s.mu.Lock()
	if s.window != window || s.current != selected {
		s.mu.Unlock()
		return s.snapshot().DialContext(ctx, m)
	}
	trial := window.alternative(selected, original, time.Now())
	s.mu.Unlock()
	node := original
	if trial != nil {
		node = trial
	}
	source := netip.AddrPortFrom(m.SrcIP, m.SrcPort)
	record := func(err error) {
		var notify, switched bool
		s.mu.Lock()
		defer func() {
			s.mu.Unlock()
			if notify {
				reportFailover(s.Name(), original.Name(), trial.Name(), switched)
			}
		}()
		if s.window != window || s.current != selected {
			return
		}
		if trial == nil {
			window.record(source, err, time.Now())
			return
		}
		if !window.armed || selected.Now() != original.Name() {
			return
		}
		next := *selected
		notify = !errors.Is(err, context.Canceled)
		if err != nil || next.Set(trial.Name()) != nil || !isEndpoint(next.Unwrap(nil, false)) {
			return
		}
		s.current = &next
		s.window = &dialFailures{nextTry: time.Now().Add(30 * time.Second)}
		switched = true
	}
	conn, err := node.DialContext(ctx, m)
	if err == nil {
		conn.AppendToChains(selected)
	}
	if err == nil && N.NeedHandshake(conn) {
		conn = callback.NewFirstWriteCallBackConn(conn, record)
	} else {
		record(err)
	}
	return conn, err
}
