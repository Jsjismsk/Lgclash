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

func TestLogLookupAliases(t *testing.T) {
	resetHistory(true)
	defer resetHistory(false)
	var calls atomic.Int32
	history.lookups = newDNSLookups(logExchange(func(_ context.Context, q dns.Question) (*dns.Msg, error) {
		calls.Add(1)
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
	history.lookups.workers.Wait()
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
		RequestLog("dns", 0)
		RequestLog("dns", 0)
		synctest.Wait()
		if active.Load() != 8 || calls.Load() != 8 {
			t.Fatal("lookup concurrency limit was not enforced")
		}
		ClearRequestLog("dns")
		add(31)
		synctest.Wait()
		if active.Load() != 0 {
			t.Fatal("clearing the log did not cancel pending work")
		}
		s := readRequests(t, "dns", 0)
		if s.DNSCount != 1 || (*s.Items)[0].Lookup != "pending" {
			t.Fatal("stale job overwrote a new record")
		}
		time.Sleep(6 * time.Second)
		synctest.Wait()
		s = readRequests(t, "dns", 0)
		if (*s.Items)[0].Lookup != "failed" || active.Load() != 0 {
			t.Fatal("lookup did not time out")
		}
		add(32)
		RequestLog("dns", 0)
		synctest.Wait()
		resetHistory(false)
		if active.Load() != 0 || readRequests(t, "dns", 0).DNSCount != 0 {
			t.Fatal("lookups survived session stop")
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
