package mobilecore

import (
	"context"
	"encoding/json"
	"net"
	"net/netip"
	"sync/atomic"
	"testing"
	"time"

	"github.com/metacubex/mihomo/component/fakeip"
	"github.com/metacubex/mihomo/component/resolver"
	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/dns"
	D "github.com/miekg/dns"
)

func TestNetworkSettings(t *testing.T) {
	previous := network
	defer func() { network = previous; testSeconds.Store(0) }()
	if ConfigureNetwork(`{"overrides":{"mtu":1400,"concurrent":"on","bypassLan":true,"dns":"192.0.2.1"}}`) != nil {
		t.Fatal("valid network options")
	}
	for _, bad := range []string{`null`, `{"overrides":{"mtu":127}}`, `{"overrides":{"mtu":1500,"dns":"172.19.0.2"}}`, `{"overrides":{"mtu":1500,"dns":"invalid"}}`} {
		if ConfigureNetwork(bad) == nil || network.Overrides.MTU != 1400 {
			t.Fatal("invalid settings changed previous options")
		}
	}
	const yaml = "proxies:\n  - {name: example, type: http, server: 192.0.2.2, port: 8080}\n"
	raw, err := effectiveRaw(yaml, network)
	if err != nil {
		t.Fatal(err)
	}
	if !raw.TCPConcurrent || len(raw.Rule) != 6 || raw.Rule[5] != "MATCH,GLOBAL" || raw.DNS.NameServer[0] != "192.0.2.1" {
		t.Fatal("overrides")
	}
	cfg, err := parseWithNetwork(yaml, t.TempDir(), network)
	if err != nil {
		t.Fatal(err)
	}
	release(cfg)
	unchanged, err := sanitized(yaml)
	if err != nil || len(unchanged.Rule) != 1 {
		t.Fatal("settings leaked into import")
	}
	if SetDelayTimeout(10) != nil || SetDelayTimeout(0) == nil || testTimeout() != 10*time.Second {
		t.Fatal("timeout")
	}
	if Resources() != "[]" || UpdateResource("DNS", "") != errStopped {
		t.Fatal("resource controls available offline")
	}
}

type cacheTestClient struct {
	queries atomic.Int32
	resets  atomic.Int32
}

func (*cacheTestClient) Address() string    { return "test.invalid" }
func (c *cacheTestClient) ResetConnection() { c.resets.Add(1) }
func (c *cacheTestClient) ExchangeContext(_ context.Context, q *D.Msg) (*D.Msg, error) {
	reply := new(D.Msg).SetReply(q)
	reply.Answer = []D.RR{&D.A{
		Hdr: D.RR_Header{Name: q.Question[0].Name, Rrtype: D.TypeA, Class: D.ClassINET, Ttl: 60},
		A:   net.IPv4(192, 0, 2, byte(c.queries.Add(1))),
	}}
	return reply, nil
}

func TestClearDNSCache(t *testing.T) {
	// Match the aggregate installed by Mihomo's executor, with four real
	// resolver caches backed by deterministic in-memory upstreams.
	var clients [4]cacheTestClient
	var caches [4]*dns.Resolver
	for i := range clients {
		caches[i] = dns.NewResolverFromClient(&clients[i])
	}
	pool, err := fakeip.New(fakeip.Options{IPNet: netip.MustParsePrefix("198.18.0.0/16"), Size: 16})
	if err != nil {
		t.Fatal(err)
	}
	oldDefault, oldSystem, oldMapper := resolver.DefaultResolver, resolver.SystemResolver, resolver.DefaultHostMapper
	defer func() {
		resolver.DefaultResolver, resolver.SystemResolver, resolver.DefaultHostMapper = oldDefault, oldSystem, oldMapper
		active = nil
		resetHistory(false)
	}()
	resolver.DefaultResolver = dns.Resolvers{Resolver: caches[0], ProxyResolver: caches[1], DirectResolver: caches[2]}
	resolver.SystemResolver = caches[3]
	resolver.DefaultHostMapper = dns.NewEnhancer(dns.EnhancerConfig{EnhancedMode: C.DNSFakeIP, FakeIPPool: pool})
	fake := pool.Lookup("live.invalid")
	active = &parsedProfile{}
	resetHistory(true)
	history.normal.add(time.Now(), &requestEntry{Host: "live.invalid", Status: "closed"})
	history.dns.add(time.Now(), &requestEntry{Host: "live.invalid", QueryType: "A"})
	normalLog, dnsLog := RequestLog("normal", 0), RequestLog("dns", 0)

	check := func(want int32) {
		t.Helper()
		for i, r := range caches {
			ips, err := r.LookupIPv4(t.Context(), "test.invalid")
			if err != nil || len(ips) != 1 || ips[0] != netip.AddrFrom4([4]byte{192, 0, 2, byte(want)}) ||
				clients[i].queries.Load() != want || clients[i].resets.Load() != 0 {
				t.Fatalf("resolver %d: got %v, %v, queries=%d, resets=%d", i, ips, err, clients[i].queries.Load(), clients[i].resets.Load())
			}
		}
	}
	check(1)
	check(1)
	if err := UpdateResource("DNS", ""); err != nil {
		t.Fatal(err)
	}
	check(2)
	check(2)
	if host, ok := resolver.FindHostByIP(fake); !ok || host != "live.invalid" {
		t.Fatal("clearing DNS answers lost a live FakeIP mapping")
	}
	if RequestLog("normal", 0) != normalLog || RequestLog("dns", 0) != dnsLog {
		t.Fatal("clearing DNS answers changed the request history")
	}
}

func TestResourceInventory(t *testing.T) {
	const profile = `
proxy-providers:
  nodes:
    type: inline
    payload:
      - {name: Local, type: http, server: 127.0.0.1, port: 8080}
rule-providers:
  sites:
    type: inline
    behavior: domain
    payload: [example.test]
rules:
  - RULE-SET,sites,DIRECT
  - MATCH,GLOBAL
`
	cfg, err := parseProfile(profile, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	active = cfg
	defer func() { active = nil; release(cfg) }()
	var list []resource
	if err := json.Unmarshal([]byte(Resources()), &list); err != nil || len(list) != 2 || list[0].Name != "nodes" || list[1].Name != "sites" || list[0].Kind != "Proxy" || list[1].Kind != "Rule" || list[0].Remote || list[1].Remote {
		t.Fatalf("unexpected resources: %#v", list)
	}
	if UpdateResource("Proxy", "nodes") == nil || UpdateResource("Rule", "sites") == nil || UpdateResource("Proxy", "unknown") == nil {
		t.Fatal("updating inline or missing provider should fail")
	}
}
