package mobilecore

import (
	"context"
	"net"
	"net/netip"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/miekg/dns"
)

func TestTypedDNSAndPrependRules(t *testing.T) {
	const settings = `{
	  "concurrent":"profile", "dnsListen":"127.0.0.1:1053", "dnsCacheAlgorithm":"lru",
	  "prependRules":"DOMAIN,global.invalid,REJECT",
	  "overrides":{
	    "bypassLan":true,
	    "dnsListen":"[::1]:1053", "dnsUseHosts":"off", "dnsUseSystemHosts":"on",
	    "dnsIpv6":"on", "dnsPreferH3":"on", "dnsRespectRules":"on",
	    "dnsMode":"fake-ip", "dnsCacheAlgorithm":"arc", "fakeIpFilterMode":"whitelist",
	    "fakeIpFilter":"+.test\n*.local", "defaultNameserver":"192.0.2.1",
	    "nameserver":"192.0.2.2\n192.0.2.3", "fallback":"192.0.2.4",
	    "proxyServerNameserver":"192.0.2.5", "directNameserver":"192.0.2.6",
	    "prependRules":"DOMAIN,first.invalid,DIRECT\nDOMAIN,second.invalid,REJECT"
	  }
	}`
	o, err := readOptions(settings)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := effectiveRaw(sample, o)
	if err != nil {
		t.Fatal(err)
	}
	d := raw.DNS
	if d.Listen != "" || o.listenAddress() != "[::1]:1053" || d.UseHosts || !d.UseSystemHosts ||
		!d.IPv6 || !d.PreferH3 || !d.RespectRules || d.CacheAlgorithm != "arc" ||
		d.EnhancedMode.String() != "fake-ip" || d.FakeIPFilterMode.String() != "whitelist" ||
		!slices.Equal(d.FakeIPFilter, []string{"+.test", "*.local"}) ||
		!slices.Equal(d.DefaultNameserver, []string{"192.0.2.1"}) ||
		!slices.Equal(d.NameServer, []string{"192.0.2.2", "192.0.2.3"}) ||
		!slices.Equal(d.Fallback, []string{"192.0.2.4"}) ||
		!slices.Equal(d.ProxyServerNameserver, []string{"192.0.2.5"}) ||
		!slices.Equal(d.DirectNameServer, []string{"192.0.2.6"}) {
		t.Fatal("typed DNS overrides did not reach the effective config")
	}
	first := []string{"DOMAIN,first.invalid,DIRECT", "DOMAIN,second.invalid,REJECT"}
	if len(raw.Rule) <= len(first) || !slices.Equal(raw.Rule[:len(first)], first) ||
		raw.Rule[len(first)] != "IP-CIDR,10.0.0.0/8,DIRECT,no-resolve" || raw.Rule[len(raw.Rule)-1] != "MATCH,自动选择" {
		t.Fatalf("incorrect rule priority %v", raw.Rule)
	}
	// Exercise the primary and fallback resolvers offline, without fetching a GeoIP database.
	if _, err := ValidateNetwork(sample+"dns: {fallback-filter: {geoip: false}}\n", t.TempDir(), settings); err != nil {
		t.Fatal(err)
	}
	o.Overrides.YAML = "rules: [\"MATCH,REJECT\"]"
	o.Overrides.Fallback = "[]"
	o.Overrides.DNSListen = "off"
	raw, err = effectiveRaw(sample, o)
	if err != nil || !slices.Equal(raw.Rule, append(first, "MATCH,REJECT")) || len(raw.DNS.Fallback) > 0 || o.listenAddress() != "" {
		t.Fatal("YAML and explicit list overrides did not compose")
	}
}

func TestRouteSettings(t *testing.T) {
	readPlan(t, sample+"ipv6: false\n", `{"concurrent":"profile","systemProxy":true,"tunEnabled":false,"routeAddress":"::/0"}`)
	options, err := readOptions(`{"concurrent":"profile","bypassPrivateRoute":true,"routeExcludeAddress":"203.0.113.0/24","dnsHijack":true,"tunStack":"mixed"}`)
	if err != nil {
		t.Fatal(err)
	}
	routes, err := options.routes(true, true, true)
	if err != nil {
		t.Fatal(err)
	}
	for address, want := range map[string]bool{
		"10.1.2.3": false, "203.0.113.7": false, "192.0.2.4": true, "2001:db8::1": true,
		"fd00::1": false, vpnDNS: true, vpnDNS6: true,
	} {
		if slices.ContainsFunc(routes, func(r string) bool {
			return netip.MustParsePrefix(r).Contains(netip.MustParseAddr(address))
		}) != want {
			t.Fatalf("incorrect handling of %s", address)
		}
	}
	for _, field := range []string{
		`"routeAddress":"x/24"`, `"tunStack":"unknown"`,
	} {
		if _, err := ValidateNetwork(sample, t.TempDir(), `{`+field+"}"); err == nil {
			t.Errorf("accepted invalid network setting %s", field)
		}
	}
	for _, field := range []string{
		`"dnsListen":"0.0.0.0:5353"`, `"dnsListen":"127.0.0.1:53"`,
		`"dnsCacheAlgorithm":"invalid"`, `"fakeIpFilterMode":"invalid"`,
		`"prependRules":"DOMAIN,example.com,missing-group"`, `"dnsRespectRules":"on"`,
		`"dnsListen":"127.0.0.1:1053","nameserver":"127.0.0.1:1053"`,
		`"dnsListen":"[::1]:1053","directNameserver":"tcp://[::1]:1053"`,
	} {
		if _, err := ValidateNetwork(sample, t.TempDir(), `{"overrides":{`+field+"}}"); err == nil {
			t.Errorf("accepted invalid setting %s", field)
		}
	}
}

func checkRouteCoverage(t *testing.T, plan map[string]any, addresses map[string]bool) {
	t.Helper()
	routes, ok := plan["routes"].([]any)
	if !ok {
		t.Fatalf("expected a custom route list, got %v", plan["routes"])
	}
	for addr, want := range addresses {
		ip := netip.MustParseAddr(addr)
		got := slices.ContainsFunc(routes, func(entry any) bool {
			return netip.MustParsePrefix(entry.(string)).Contains(ip)
		})
		if got != want {
			t.Errorf("route coverage for %s = %t, want %t", addr, got, want)
		}
	}
}

func TestNetworkPlanKeepsFakeIPPools(t *testing.T) {
	t.Run("default pools and explicit exclusions", func(t *testing.T) {
		profile := sample + "ipv6: true\ndns: {enable: true, ipv6: true, enhanced-mode: fake-ip}\n"
		opts := `{"bypassPrivateRoute":true,"routeExcludeAddress":"198.18.0.0/16\nfd00:abcd::/48"}`
		checkRouteCoverage(t, readPlan(t, profile, opts), map[string]bool{
			"198.18.0.4": true, "fc00:198:18::4": true,
			"fc00:198:18:1::4": false, "fd00:abcd::4": false, "10.1.2.3": false,
			"192.0.2.4": true, "2001:db8::4": true,
			vpnDNS: true, vpnDNS6: true,
		})
	})

	t.Run("custom pools and restricted includes", func(t *testing.T) {
		profile := sample + `
ipv6: true
dns:
  enable: true
  ipv6: true
  enhanced-mode: fake-ip
  fake-ip-range: 10.21.0.9/24
  fake-ip-range6: fd42:1234::9/64
`
		opts := `{"bypassPrivateRoute":true,"routeAddress":"192.0.2.0/24\n2001:db8::/32"}`
		checkRouteCoverage(t, readPlan(t, profile, opts), map[string]bool{
			"10.21.0.4": true, "fd42:1234::4": true,
			"10.21.1.4": false, "fd42:1234:0:1::4": false,
			"198.18.0.4": false, "fc00:198:18::4": false,
			"192.0.2.4": true, "2001:db8::4": true,
			vpnDNS: true, vpnDNS6: true,
		})
	})
}

func TestNetworkPlanOnlyRoutesActiveFakeIPPools(t *testing.T) {
	const profile = sample + `
ipv6: true
dns:
  enable: true
  ipv6: true
  enhanced-mode: fake-ip
  fake-ip-range: 10.21.0.9/24
  fake-ip-range6: fd42:1234::9/64
`
	for _, tc := range []struct {
		name, overrides string
		v4, v6          bool
	}{
		{"DNS disabled", `{"dnsEnabled":"off"}`, false, false},
		{"redir-host mode", `{"dnsMode":"redir-host"}`, false, false},
		{"global IPv6 disabled", `{"ipv6":"off"}`, true, false},
		{"DNS IPv6 disabled", `{"dnsIpv6":"off"}`, true, false},
		{"IPv4 pool explicitly disabled", `{"yaml":"dns: {fake-ip-range: ''}"}`, false, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			opts := `{"bypassPrivateRoute":true,"overrides":` + tc.overrides + "}"
			checkRouteCoverage(t, readPlan(t, profile, opts), map[string]bool{
				"10.21.0.4": tc.v4, "fd42:1234::4": tc.v6,
				"10.21.1.4": false, "fd42:1234:0:1::4": false,
			})
		})
	}
	const proxyOnly = `{"tunEnabled":false,"systemProxy":true,"bypassPrivateRoute":true}`
	if plan := readPlan(t, profile, proxyOnly); plan["routes"] != nil {
		t.Fatalf("system proxy mode installed TUN routes: %v", plan["routes"])
	}
}

func TestRouteLimitIncludesVirtualAddresses(t *testing.T) {
	addresses := make([]string, 1023)
	for i := range addresses {
		// A host route per /24 keeps the builder from coalescing entries.
		ip := netip.AddrFrom4([4]byte{100, byte(i / 256), byte(i % 256), 1})
		addresses[i] = ip.String() + "/32"
	}
	fake := netip.MustParsePrefix("198.18.0.0/16")
	opts := networkOptions{TunEnabled: true, RouteAddress: strings.Join(addresses[:1022], "\n")}
	routes, err := opts.routes(false, true, false, fake)
	if err != nil || len(routes) != 1024 {
		t.Fatalf("1024 routes should be accepted, got %d routes and %v", len(routes), err)
	}
	opts.RouteAddress = strings.Join(addresses, "\n")
	if _, err := opts.routes(false, true, false, fake); err != errNetwork {
		t.Fatalf("1025 routes should be rejected, got %v", err)
	}
}

type localTestResolver struct{}

func (localTestResolver) ServeMsg(_ context.Context, question *dns.Msg) (*dns.Msg, error) {
	return new(dns.Msg).SetReply(question), nil
}

func TestLocalDNSLifecycle(t *testing.T) {
	port, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	address := port.Addr().String()
	if startDNSListener(address, localTestResolver{}) == nil {
		t.Fatal("an occupied DNS port must fail startup")
	}
	port.Close()
	defer stopDNSListener()
	for range 2 {
		if err := startDNSListener(address, localTestResolver{}); err != nil {
			t.Fatal(err)
		}
		for _, transport := range []string{"udp", "tcp"} {
			client := &dns.Client{Net: transport, Timeout: time.Second}
			q := new(dns.Msg).SetQuestion("test.invalid.", dns.TypeAAAA)
			if reply, _, err := client.Exchange(q, address); err != nil || reply.Id != q.Id {
				t.Fatalf("invalid %s DNS reply: %v", transport, err)
			}
		}
		stopDNSListener()
	}
}
