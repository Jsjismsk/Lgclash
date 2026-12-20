//go:build with_gvisor && mihomo_overlay && (darwin || linux)

package mobilecore

import (
	"errors"
	"fmt"
	"net"
	"net/netip"
	"sync"
	"sync/atomic"
	"syscall"
	"testing"
	"time"

	"github.com/metacubex/mihomo/component/resolver"
	"github.com/miekg/dns"
)

func TestVpnFakeIPLog(t *testing.T) {
	// Only the profile's nameserver-policy can reach this loopback server.
	// The upstream lookup must start before any log is read. Hold the upstream
	// reply to check the app still receives its virtual address immediately.
	conn, err := net.ListenPacket("udp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	gate := make(chan struct{})
	started := make(chan struct{})
	release := sync.OnceFunc(func() { close(gate) })
	var queries atomic.Int32
	upstream := &dns.Server{PacketConn: conn, Handler: dns.HandlerFunc(func(w dns.ResponseWriter, q *dns.Msg) {
		reply := new(dns.Msg).SetReply(q)
		name := q.Question[0].Name
		last := byte(11)
		if name == "logged.invalid." {
			if queries.Add(1) == 1 {
				close(started)
			} else {
				last = 22
			}
			select {
			case <-gate:
			case <-time.After(2 * time.Second):
				t.Error("DNS history read blocked on the upstream reply")
			}
		} else if name != "filtered.invalid." {
			t.Errorf("unexpected upstream lookup for %s", name)
		}
		reply.Answer = []dns.RR{&dns.A{
			Hdr: dns.RR_Header{Name: name, Rrtype: dns.TypeA, Class: dns.ClassINET, Ttl: 60},
			A:   net.IPv4(203, 0, 113, last),
		}}
		if err := w.WriteMsg(reply); err != nil {
			t.Error(err)
		}
	})}
	go func() {
		if err := upstream.ActivateAndServe(); err != nil {
			t.Error(err)
		}
	}()
	defer upstream.Shutdown()
	defer release()

	profile := sample + fmt.Sprintf(`hosts: {local.invalid: 10.0.0.9}
dns:
  enhanced-mode: fake-ip
  fake-ip-range: 198.51.100.1/24
  fake-ip-filter: [filtered.invalid]
  use-system-hosts: false
  default-nameserver: [127.0.0.1]
  nameserver: [rcode://refused]
  nameserver-policy:
    '+.invalid': 'udp://%s'
`, conn.LocalAddr())
	pair := vpnPair(t)
	if err := Start(profile, t.TempDir(), int64(pair[0]), guardFunc(func(int64) bool { return true }), "rule"); err != nil {
		t.Fatal(err)
	}
	if vpnA(t, pair, "local.invalid").String() != "10.0.0.9" || vpnA(t, pair, "filtered.invalid").String() != "203.0.113.11" {
		t.Fatal("hosts or filtered response changed")
	}
	fake := vpnA(t, pair, "logged.invalid")
	if !netip.MustParsePrefix("198.51.100.0/24").Contains(fake) {
		t.Fatalf("client did not receive a Fake-IP: %s", fake)
	}
	select {
	case <-started:
	case <-time.After(time.Second):
		t.Fatal("the Fake-IP sample was not started until a log read")
	}

	first := readRequests(t, "dns", 0)
	if len(*first.Items) != 3 {
		t.Fatalf("unexpected DNS history: %+v", first)
	}
	pending := (*first.Items)[0]
	if pending.FakeIP != fake.String() || pending.Lookup != "pending" || len(pending.Answers) != 0 {
		t.Fatalf("virtual address presented as a real answer: %+v", pending)
	}
	for i, want := range []string{"203.0.113.11", "10.0.0.9"} {
		e := (*first.Items)[i+1]
		if e.FakeIP != "" || e.Lookup != "" || len(e.Answers) != 1 || e.Answers[0] != want {
			t.Fatalf("ordinary answer misidentified: %+v", e)
		}
	}
	for range 3 {
		if readRequests(t, "dns", first.Revision).Items != nil {
			t.Fatal("rereading a pending answer changed the snapshot")
		}
	}
	release()
	waitForAnswer := func(revision int64, count int) requestSnapshot {
		t.Helper()
		for deadline := time.Now().Add(3 * time.Second); ; time.Sleep(10 * time.Millisecond) {
			if time.Now().After(deadline) {
				t.Fatalf("no real IP in DNS history, upstream queries: %d", queries.Load())
			}
			next := readRequests(t, "dns", revision)
			if next.Items == nil {
				continue
			}
			if len(*next.Items) != count {
				t.Fatalf("upstream lookup changed DNS history length: %d", len(*next.Items))
			}
			if len((*next.Items)[0].Answers) > 0 {
				return next
			}
			revision = next.Revision
		}
	}
	resolved := waitForAnswer(first.Revision, 3)
	e := (*resolved.Items)[0]
	if e.ID != pending.ID || e.Status != "NOERROR" || e.Duration != pending.Duration || e.Lookup != "resolved" || e.FakeIP != fake.String() ||
		e.Answers[0] != "203.0.113.11" || queries.Load() != 1 {
		t.Fatalf("unexpected updated record: %+v, queries: %d", e, queries.Load())
	}

	// Logging must not populate the resolver's cache, but a real lookup
	// should be reusable for the next log without another upstream request.
	query := new(dns.Msg).SetQuestion("logged.invalid.", dns.TypeA)
	if _, err := resolver.DefaultResolver.ExchangeContext(t.Context(), query); err != nil || queries.Load() != 2 {
		t.Fatalf("normal lookup did not reach upstream: %v, queries: %d", err, queries.Load())
	}
	if vpnA(t, pair, "logged.invalid") != fake {
		t.Fatal("logging changed the Fake-IP mapping")
	}
	cached := waitForAnswer(resolved.Revision, 4)
	latest, prior := (*cached.Items)[0], (*cached.Items)[1]
	if latest.Lookup != "resolved" || latest.Answers[0] != "203.0.113.22" || queries.Load() != 2 {
		t.Fatalf("log did not reuse the cached answer: %+v, queries: %d", latest, queries.Load())
	}
	if prior.ID != e.ID || len(prior.Answers) != 1 || prior.Answers[0] != e.Answers[0] {
		t.Fatalf("new lookup rewrote historical answer: %+v", prior)
	}
	Stop()
	if log := readRequests(t, "dns", 0); log.Running || log.DNSCount != 0 {
		t.Fatal("Fake-IP history survived stop")
	}
}

func TestVpnFakeIPv6Log(t *testing.T) {
	// A socketpair has no actual interface for Mihomo's IPv6 probe.
	t.Setenv("SKIP_SYSTEM_IPV6_CHECK", "true")
	conn, err := net.ListenPacket("udp6", "[::1]:0")
	if errors.Is(err, syscall.EAFNOSUPPORT) || errors.Is(err, syscall.EADDRNOTAVAIL) {
		t.Skip("IPv6 loopback unavailable")
	}
	if err != nil {
		t.Fatal(err)
	}
	upstream := &dns.Server{PacketConn: conn, Handler: dns.HandlerFunc(func(w dns.ResponseWriter, q *dns.Msg) {
		query := q.Question[0]
		if query.Name != "six.invalid." || query.Qtype != dns.TypeAAAA {
			t.Errorf("unexpected upstream lookup: %v", query)
		}
		reply := new(dns.Msg).SetReply(q)
		reply.Answer = []dns.RR{&dns.AAAA{
			Hdr:  dns.RR_Header{Name: query.Name, Rrtype: dns.TypeAAAA, Class: dns.ClassINET, Ttl: 60},
			AAAA: net.ParseIP("2001:db8::42"),
		}}
		if err := w.WriteMsg(reply); err != nil {
			t.Error(err)
		}
	})}
	go func() {
		if err := upstream.ActivateAndServe(); err != nil {
			t.Error(err)
		}
	}()
	defer upstream.Shutdown()
	pair := vpnPair(t)
	profile := sample + fmt.Sprintf(`ipv6: true
dns:
  enable: true
  ipv6: true
  enhanced-mode: fake-ip
  fake-ip-range6: fd00:198:18::1/64
  use-system-hosts: false
  default-nameserver: [127.0.0.1]
  nameserver: ['udp://%s']
`, conn.LocalAddr())
	if err := Start(profile, t.TempDir(), int64(pair[0]), guardFunc(func(int64) bool { return true }), "rule"); err != nil {
		t.Fatal(err)
	}
	answer := vpnQuestion(t, pair, vpnDNS6, "six.invalid", dns.TypeAAAA)
	if len(answer.Answer) != 1 {
		t.Fatalf("missing AAAA reply: %v", answer)
	}
	fake := answer.Answer[0].(*dns.AAAA).AAAA.String()
	if !netip.MustParsePrefix("fd00:198:18::/64").Contains(netip.MustParseAddr(fake)) {
		t.Fatalf("unexpected synthesized address %s", fake)
	}
	// Even the first snapshot after the upstream has answered must already
	// contain the AAAA sample. It may not take another UI poll to kick it off.
	// The UDP socket orders the wire response, but it is not a Go
	// synchronization primitive. Pair with requestRing.add's lock before
	// waiting on the group that it populated. No other packets are sent.
	history.Lock()
	session := history.lookups
	recorded := history.dns.size
	history.Unlock()
	if session == nil || recorded != 1 {
		t.Fatal("DNS lookup was not registered before the response")
	}
	session.workers.Wait()
	log := readRequests(t, "dns", 0)
	if log.DNSCount != 1 || log.NormalCount != 0 {
		t.Fatalf("unexpected DNS history: %+v", log)
	}
	entry := (*log.Items)[0]
	if entry.QueryType != "AAAA" || entry.Lookup != "resolved" || entry.FakeIP != fake ||
		len(entry.Answers) != 1 || entry.Answers[0] != "2001:db8::42" {
		t.Fatalf("unexpected IPv6 DNS history: %+v", entry)
	}
}
