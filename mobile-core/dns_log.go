package mobilecore

import (
	"context"
	"errors"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/metacubex/mihomo/component/resolver"
	"github.com/miekg/dns"
)

// The staged Mihomo service reports the actual answering middleware. Address
// ranges alone cannot tell a synthetic IP from a legitimate local response.
type dnsTrace struct {
	context.Context
	fake bool
}

func (t *dnsTrace) MarkFakeIP() { t.fake = true }

func (entry *requestEntry) recordFakeAnswer(q dns.Question, msg *dns.Msg) {
	for _, rr := range msg.Answer {
		switch v := rr.(type) {
		case *dns.CNAME:
			entry.Aliases = append(entry.Aliases, logLabel(strings.TrimSuffix(v.Target, ".")))
			continue
		case *dns.A:
			entry.FakeIP = v.A.String()
		case *dns.AAAA:
			entry.FakeIP = v.AAAA.String()
		default:
			continue
		}
		// The owner of the synthesized record is the final name after any
		// hosts alias. Never replay the client's message, EDNS or other data.
		name := strings.ToLower(rr.Header().Name)
		entry.Lookup = "failed"
		if _, ok := dns.IsDomainName(name); ok && len(name) <= 255 && name != "." &&
			q.Qclass == dns.ClassINET && q.Qtype == rr.Header().Rrtype {
			entry.question = dns.Question{Name: dns.Fqdn(name), Qtype: q.Qtype, Qclass: dns.ClassINET}
			entry.Lookup = "pending"
		}
		return
	}
}

type logResolver interface {
	ExchangeForLog(context.Context, dns.Question) (*dns.Msg, error)
}

// Normal answers are copied directly from the reply. Fake-IP replies contain
// no real address, so capture a separate, contemporaneous sample through the
// same profile. Reading a log must never cause DNS traffic.
type dnsLookups struct {
	resolver logResolver
	workers  sync.WaitGroup
	ctx      context.Context
	cancel   context.CancelFunc
	active   map[dns.Question]bool
}

func newDNSLookups(r logResolver) *dnsLookups {
	l := &dnsLookups{resolver: r, active: make(map[dns.Question]bool)}
	l.reset()
	return l
}

func (l *dnsLookups) reset() {
	if l.cancel != nil {
		l.cancel()
	}
	l.ctx, l.cancel = context.WithCancel(context.Background())
}

// The ring itself is the bounded FIFO. Start on insertion and drain on
// completion, even while the UI is closed. Do not resolve old names minutes
// later after a burst: the time budget starts with the original question.
// All ring and active-map accesses hold history.Lock.
func (l *dnsLookups) schedule(r *requestRing) {
	const concurrency = 8
	for i := 0; i < r.size && len(l.active) < concurrency; i++ {
		slot := (r.next - r.size + requestLimit + i) % requestLimit
		entry := r.slots[slot]
		q := entry.question
		if entry.Lookup != "pending" || l.active[q] {
			continue
		}
		deadline := entry.sampleStart.Add(resolver.DefaultDNSTimeout)
		if time.Until(deadline) <= 0 {
			updated := *entry
			updated.Lookup = "timeout"
			r.slots[slot] = &updated
			r.revision++
			continue
		}
		l.active[q] = true
		session := l.ctx
		l.workers.Go(func() { l.capture(session, r, q, deadline) })
	}
}

func (l *dnsLookups) capture(session context.Context, r *requestRing, q dns.Question, deadline time.Time) {
	ctx, cancel := context.WithDeadline(session, deadline)
	var msg *dns.Msg
	err := ctx.Err()
	if err == nil {
		msg, err = l.resolver.ExchangeForLog(ctx, q)
	}
	finished := time.Now()
	cancel()

	ips, aliases, state := lookupResult(msg, err, q.Qtype)
	if !finished.Before(deadline) || errors.Is(err, context.DeadlineExceeded) {
		ips, aliases, state = nil, nil, "timeout"
	}

	history.Lock()
	defer history.Unlock()
	delete(l.active, q)
	if history.lookups != l {
		return
	}
	// Even after a clear, new rows may be waiting for this worker's slot.
	defer l.schedule(r)
	if session.Err() != nil {
		return
	}
	for index, e := range r.slots[:r.size] {
		// Only overlapping questions share this sample. A subsequent query
		// can have a different answer, even if the Fake-IP is unchanged.
		if e.Lookup != "pending" || e.question != q || e.sampleStart.After(finished) {
			continue
		}
		updated := *e
		updated.Answers = slices.DeleteFunc(slices.Clone(ips), func(ip string) bool { return ip == e.FakeIP })
		updated.Aliases = append(slices.Clone(e.Aliases), aliases...)
		updated.Lookup = state
		if state == "resolved" && len(updated.Answers) == 0 {
			updated.Lookup = "empty"
		}
		r.slots[index] = &updated
		r.revision++
	}
}

func lookupResult(msg *dns.Msg, err error, qtype uint16) (ips, aliases []string, state string) {
	if err != nil || msg == nil || msg.Rcode != dns.RcodeSuccess && msg.Rcode != dns.RcodeNameError {
		return nil, nil, "failed"
	}
	if msg.Rcode == dns.RcodeSuccess {
		for _, rr := range msg.Answer {
			var ip string
			switch v := rr.(type) {
			case *dns.A:
				if qtype == dns.TypeA {
					ip = v.A.String()
				}
			case *dns.AAAA:
				if qtype == dns.TypeAAAA {
					ip = v.AAAA.String()
				}
			case *dns.CNAME:
				if len(aliases) < 16 {
					aliases = append(aliases, logLabel(strings.TrimSuffix(v.Target, ".")))
				}
			}
			if ip != "" && !slices.Contains(ips, ip) {
				ips = append(ips, ip)
				if len(ips) == 16 {
					break
				}
			}
		}
	}
	if len(ips) == 0 {
		return nil, aliases, "empty"
	}
	return ips, aliases, "resolved"
}
