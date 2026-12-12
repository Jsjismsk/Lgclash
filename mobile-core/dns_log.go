package mobilecore

import (
	"context"
	"slices"
	"strings"
	"sync"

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

// Jobs are started only by reads of the DNS log. No logging lookup runs on
// the packet path, and leaving the page stops scheduling more batches.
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

// Called with history locked. Prioritize recent rows and coalesce duplicate
// questions, even when many different apps ask for the same host at once.
func (l *dnsLookups) schedule(r *requestRing) {
	const concurrency = 8
	for i := 0; i < r.size && len(l.active) < concurrency; i++ {
		entry := r.slots[(r.next-1-i+requestLimit)%requestLimit]
		q := entry.question
		if entry.Lookup != "pending" || l.active[q] {
			continue
		}
		l.active[q] = true
		session := l.ctx
		l.workers.Go(func() {
			ctx, cancel := context.WithTimeout(session, resolver.DefaultDNSTimeout)
			msg, err := l.resolver.ExchangeForLog(ctx, q)
			cancel()
			ips, aliases, state := lookupResult(msg, err, q.Qtype)
			history.Lock()
			defer history.Unlock()
			delete(l.active, q)
			if history.lookups != l || session.Err() != nil {
				return
			}
			// A slot may now hold a new record, or a copy with a late UID.
			// Only merge answers into still-pending rows of this question.
			for index, e := range r.slots[:r.size] {
				if e.Lookup != "pending" || e.question != q {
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
		})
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
