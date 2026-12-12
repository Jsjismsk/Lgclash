package mobilecore

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/miekg/dns"
)

func readRequests(t *testing.T, kind string, revision int64) requestSnapshot {
	t.Helper()
	var log requestSnapshot
	if err := json.Unmarshal([]byte(RequestLog(kind, revision)), &log); err != nil {
		t.Fatal(err)
	}
	if revision == 0 && log.Items == nil {
		t.Fatal("first read must include items")
	}
	return log
}

func TestRequestLogLimits(t *testing.T) {
	resetHistory(true)
	defer resetHistory(false)
	for i := range requestLimit + 10 {
		for _, r := range []*requestRing{&history.normal, &history.dns} {
			r.add(time.Now(), &requestEntry{Host: strconv.Itoa(i)})
		}
	}
	for _, kind := range []string{"dns", "normal"} {
		s := readRequests(t, kind, 0)
		if !s.Running || s.DNSCount != requestLimit || s.NormalCount != requestLimit || len(*s.Items) != requestLimit ||
			(*s.Items)[0].Host != "309" || (*s.Items)[requestLimit-1].Host != "10" {
			t.Fatalf("bad %s history: %+v", kind, s)
		}
		if readRequests(t, kind, s.Revision).Items != nil {
			t.Fatal("unchanged list was sent again")
		}
	}
	dnsRev := readRequests(t, "dns", 0).Revision
	start := time.Now()
	ClearRequestLog("normal")
	history.normal.add(start, &requestEntry{Host: "stale.invalid"})
	s := readRequests(t, "dns", dnsRev)
	if s.NormalCount != 0 || s.DNSCount != requestLimit || s.Items != nil {
		t.Fatalf("clearing normal altered DNS or accepted stale entry: %+v", s)
	}
}

type dnsReply func(context.Context, *dns.Msg) (*dns.Msg, error)

func (f dnsReply) ServeMsg(ctx context.Context, msg *dns.Msg) (*dns.Msg, error) {
	return f(ctx, msg)
}

func TestRequestDNSPrivacy(t *testing.T) {
	resetHistory(true)
	defer resetHistory(false)
	q := new(dns.Msg).SetQuestion("test.invalid.", dns.TypeAAAA)
	reply := new(dns.Msg).SetReply(q)
	reply.Answer = []dns.RR{
		&dns.CNAME{Target: "alias.invalid."},
		&dns.AAAA{AAAA: net.ParseIP("2001:db8::1")},
		&dns.TXT{Txt: []string{"private-text"}},
	}
	service := requestDNS{dnsReply(func(context.Context, *dns.Msg) (*dns.Msg, error) { return reply, nil })}
	if msg, err := service.ServeMsg(t.Context(), q); msg != reply || err != nil {
		t.Fatal("observer changed the response")
	}
	reply.Rcode = dns.RcodeNameError
	reply.Answer = nil
	service.ServeMsg(t.Context(), q)
	secret := errors.New("private-error")
	service.Service = dnsReply(func(context.Context, *dns.Msg) (*dns.Msg, error) { return nil, secret })
	if _, err := service.ServeMsg(t.Context(), q); err != secret {
		t.Fatal("observer changed the service error")
	}
	log := readRequests(t, "dns", 0)
	items := *log.Items
	if len(items) != 3 || items[0].Status != "SERVFAIL" || items[1].Status != "NXDOMAIN" ||
		items[2].QueryType != "AAAA" || !slices.Equal(items[2].Answers, []string{"alias.invalid", "2001:db8::1"}) ||
		strings.Contains(RequestLog("dns", 0), "private-") {
		t.Fatal("DNS response filtering or error code mapping failed")
	}
	service.Service = dnsReply(func(context.Context, *dns.Msg) (*dns.Msg, error) {
		ClearRequestLog("dns")
		return reply, nil
	})
	service.ServeMsg(t.Context(), q)
	if readRequests(t, "dns", 0).DNSCount != 0 {
		t.Fatal("late DNS response restored a cleared entry")
	}
}

func TestRequestLogConcurrent(t *testing.T) {
	resetHistory(true)
	defer resetHistory(false)
	var wg sync.WaitGroup
	for _, kind := range []string{"normal", "dns"} {
		wg.Go(func() {
			for range 60 {
				RequestLog(kind, 0)
				ClearRequestLog(kind)
			}
		})
	}
	for _, r := range []*requestRing{&history.normal, &history.dns} {
		wg.Go(func() {
			for range 1000 {
				r.add(time.Now(), &requestEntry{Host: "test.invalid"})
			}
		})
	}
	wg.Wait()
}
