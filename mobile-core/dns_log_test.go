package mobilecore

import (
	"context"
	"net"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/miekg/dns"
)

type logExchange func(context.Context, dns.Question) (*dns.Msg, error)

func (f logExchange) ExchangeForLog(ctx context.Context, q dns.Question) (*dns.Msg, error) {
	return f(ctx, q)
}

// A reply on the VPN socket does not synchronize the test with the relay's
// first workers.Go. Observe the published rows under the same lock as schedule
// and capture, without opening the log or waiting on a live WaitGroup.
func waitForDNSSamples(t *testing.T, count int) {
	t.Helper()
	for deadline := time.Now().Add(3 * time.Second); ; time.Sleep(time.Millisecond) {
		history.Lock()
		done := history.dns.size >= count && history.lookups != nil && len(history.lookups.active) == 0
		history.Unlock()
		if done {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %d DNS samples", count)
		}
	}
}

func TestLogLookupAliases(t *testing.T) {
	resetHistory(true)
	defer resetHistory(false)
	var calls atomic.Int32
	release := make(chan struct{})
	history.lookups = newDNSLookups(logExchange(func(_ context.Context, q dns.Question) (*dns.Msg, error) {
		calls.Add(1)
		<-release
		if q.Name != "alias.invalid." || q.Qtype != dns.TypeA {
			t.Errorf("unexpected lookup: %v", q)
		}
		return &dns.Msg{Answer: []dns.RR{
			&dns.CNAME{Target: "edge.invalid."}, &dns.A{A: net.IPv4(192, 0, 2, 7)}, &dns.A{A: net.IPv4(192, 0, 2, 7)},
			&dns.A{A: net.IPv4(198, 18, 0, 4)}, &dns.A{A: net.IPv4(10, 2, 3, 4)}, &dns.TXT{Txt: []string{"private-text"}},
		}}, nil
	}))
	service := requestDNS{dnsReply(func(ctx context.Context, msg *dns.Msg) (*dns.Msg, error) {
		ctx.(*dnsTrace).MarkFakeIP()
		reply := new(dns.Msg).SetReply(msg)
		reply.Answer = []dns.RR{
			&dns.CNAME{Target: "Alias.invalid."},
			&dns.A{Hdr: dns.RR_Header{Name: "Alias.invalid.", Rrtype: dns.TypeA}, A: net.IPv4(198, 18, 0, 4)},
		}
		return reply, nil
	})}
	for range 3 {
		q := new(dns.Msg).SetQuestion("local.invalid.", dns.TypeA)
		_, _ = service.ServeMsg(t.Context(), q)
	}
	first := readRequests(t, "dns", 0)
	close(release)
	waitForDNSSamples(t, 3)
	next := readRequests(t, "dns", first.Revision)
	if calls.Load() != 1 || next.Items == nil || len(*next.Items) != 3 || strings.Contains(RequestLog("dns", 0), "private-text") {
		t.Fatal("expected a single query and three sanitized records")
	}
	for _, e := range *next.Items {
		if e.Status != "NOERROR" || e.Host != "local.invalid" || e.Lookup != "resolved" || e.FakeIP != "198.18.0.4" ||
			!slices.Equal(e.Answers, []string{"192.0.2.7", "10.2.3.4"}) || !slices.Equal(e.Aliases, []string{"Alias.invalid", "edge.invalid"}) {
			t.Fatalf("bad alias resolution: %+v", e)
		}
	}
}

func TestLogLookupLifecycle(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		resetHistory(true)
		defer resetHistory(false)
		var calls, active atomic.Int32
		history.lookups = newDNSLookups(logExchange(func(ctx context.Context, q dns.Question) (*dns.Msg, error) {
			calls.Add(1)
			active.Add(1)
			defer active.Add(-1)
			<-ctx.Done()
			return nil, ctx.Err()
		}))
		add := func(i int) {
			q := dns.Question{Name: strconv.Itoa(i) + ".invalid.", Qtype: dns.TypeA, Qclass: dns.ClassINET}
			history.dns.add(time.Now(), &requestEntry{Host: q.Name, Lookup: "pending", FakeIP: "198.18.0.4", question: q})
		}
		for i := range 32 {
			add(i)
		}
		synctest.Wait()
		if active.Load() != 8 || calls.Load() != 8 {
			t.Fatal("lookup concurrency limit was not enforced")
		}
		ClearRequestLog("dns")
		add(0)
		synctest.Wait()
		if active.Load() != 1 || calls.Load() != 9 {
			t.Fatal("clearing the log did not cancel pending work")
		}
		s := readRequests(t, "dns", 0)
		if s.DNSCount != 1 || (*s.Items)[0].Lookup != "pending" {
			t.Fatal("stale job overwrote a new record")
		}
		time.Sleep(6 * time.Second)
		synctest.Wait()
		s = readRequests(t, "dns", 0)
		if (*s.Items)[0].Lookup != "timeout" || active.Load() != 0 {
			t.Fatal("lookup did not time out")
		}
		// A slow upstream must not postpone the rest of a burst until a
		// different moment. Queued requests share the original time budget.
		before := calls.Load()
		for i := range 16 {
			add(i)
		}
		synctest.Wait()
		time.Sleep(6 * time.Second)
		synctest.Wait()
		for _, item := range *readRequests(t, "dns", 0).Items {
			if item.Lookup != "timeout" {
				t.Fatalf("expired request left pending: %+v", item)
			}
		}
		if calls.Load()-before != 8 {
			t.Fatal("started a new upstream lookup for an expired request")
		}
		add(32)
		synctest.Wait()
		resetHistory(false)
		if active.Load() != 0 || readRequests(t, "dns", 0).DNSCount != 0 {
			t.Fatal("lookups survived session stop")
		}
	})
}

func TestDNSLateReplyAfterRestart(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		resetHistory(true)
		defer resetHistory(false)
		resolver := logExchange(func(_ context.Context, q dns.Question) (*dns.Msg, error) {
			if q.Name != "new.invalid." {
				t.Errorf("stale question reached the new resolver: %s", q.Name)
			}
			return new(dns.Msg), nil
		})
		history.lookups = newDNSLookups(resolver)
		add := func(start time.Time, name string) {
			q := dns.Question{Name: name, Qtype: dns.TypeAAAA, Qclass: dns.ClassINET}
			history.dns.add(start, &requestEntry{Host: name, Lookup: "pending", question: q})
		}

		// A relay can finish a prior session's reply after a new pool is live.
		release := make(chan struct{})
		go func(start time.Time) {
			<-release
			add(start, "old.invalid.")
			add(time.Now(), "new.invalid.")
		}(time.Now())
		resetHistory(false)
		time.Sleep(time.Millisecond)
		resetHistory(true)
		history.lookups = newDNSLookups(resolver)
		close(release)
		waitForDNSSamples(t, 1)
		items := *readRequests(t, "dns", 0).Items
		if len(items) != 1 || items[0].Host != "new.invalid." || items[0].Lookup != "empty" {
			t.Fatalf("unexpected DNS history after restart: %+v", items)
		}
	})
}

func TestLogLookupNoAnswerAndIPv6(t *testing.T) {
	nxdomain := new(dns.Msg)
	nxdomain.Rcode = dns.RcodeNameError
	if ips, _, state := lookupResult(nxdomain, nil, dns.TypeA); state != "empty" || len(ips) > 0 {
		t.Fatal("expected no address")
	}
	ip6 := &dns.AAAA{AAAA: net.ParseIP("2001:db8::8")}
	if ips, _, state := lookupResult(&dns.Msg{Answer: []dns.RR{ip6}}, nil, dns.TypeAAAA); state != "resolved" ||
		!slices.Equal(ips, []string{"2001:db8::8"}) {
		t.Fatal("expected an IPv6 address")
	}
}

// Simulate a DNS record changing before the first visit to the log page.
func TestDNSCapturesEachAnswerWithoutReaders(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		resetHistory(true)
		defer resetHistory(false)
		var calls atomic.Int32
		history.lookups = newDNSLookups(logExchange(func(_ context.Context, _ dns.Question) (*dns.Msg, error) {
			last := calls.Add(1)
			return &dns.Msg{Answer: []dns.RR{&dns.A{A: net.IPv4(203, 0, 113, byte(last))}}}, nil
		}))
		service := requestDNS{dnsReply(func(ctx context.Context, msg *dns.Msg) (*dns.Msg, error) {
			ctx.(*dnsTrace).MarkFakeIP()
			reply := new(dns.Msg).SetReply(msg)
			reply.Answer = []dns.RR{&dns.A{
				Hdr: dns.RR_Header{Name: msg.Question[0].Name, Rrtype: dns.TypeA}, A: net.IPv4(198, 18, 0, 5),
			}}
			return reply, nil
		})}
		for range 2 {
			reply, err := service.ServeMsg(t.Context(), new(dns.Msg).SetQuestion("changing.invalid.", dns.TypeA))
			if err != nil || reply.Answer[0].(*dns.A).A.String() != "198.18.0.5" {
				t.Fatal("log capture changed the wire answer")
			}
			synctest.Wait()
			time.Sleep(time.Minute)
		}
		if calls.Load() != 2 {
			t.Fatal("results were not captured at query time")
		}
		log := readRequests(t, "dns", 0)
		rows := *log.Items
		if len(rows) != 2 || !slices.Equal(rows[0].Answers, []string{"203.0.113.2"}) ||
			!slices.Equal(rows[1].Answers, []string{"203.0.113.1"}) {
			t.Fatalf("historical answers changed: %s", RequestLog("dns", 0))
		}
		for range 3 {
			RequestLog("dns", 0)
			RequestLog("normal", 0)
		}
		synctest.Wait()
		if calls.Load() != 2 || readRequests(t, "dns", log.Revision).Items != nil {
			t.Fatal("opening the log triggered a DNS query or rewrote a record")
		}
	})
}

func TestDNSQueueDrainsWithoutPolling(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		resetHistory(true)
		defer resetHistory(false)
		var calls atomic.Int32
		history.lookups = newDNSLookups(logExchange(func(ctx context.Context, q dns.Question) (*dns.Msg, error) {
			calls.Add(1)
			time.Sleep(10 * time.Millisecond)
			return new(dns.Msg), nil
		}))
		for i := range 32 {
			q := dns.Question{Name: strconv.Itoa(i) + ".invalid.", Qtype: dns.TypeA, Qclass: dns.ClassINET}
			history.dns.add(time.Now(), &requestEntry{Host: q.Name, Lookup: "pending", question: q})
		}
		time.Sleep(time.Second)
		synctest.Wait()
		if calls.Load() != 32 {
			t.Fatalf("only %d captured", calls.Load())
		}
		for _, row := range *readRequests(t, "dns", 0).Items {
			if row.Lookup != "empty" {
				t.Fatalf("record did not settle: %v", row)
			}
		}
	})
}
