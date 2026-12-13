package mobilecore

import (
	"context"
	"net"
	"net/netip"
	"slices"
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
