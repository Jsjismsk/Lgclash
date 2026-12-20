package mobilecore

import (
	"encoding/json"
	"fmt"
	"maps"
	"reflect"
	"slices"
	"strings"
	"testing"
)

func patchOptions(patch string) string {
	b, err := json.Marshal(map[string]any{
		"concurrent": "profile",
		"overrides":  map[string]string{"yaml": patch},
	})
	if err != nil {
		panic(err)
	}
	return string(b)
}

func readPlan(t *testing.T, profile, options string) map[string]any {
	t.Helper()
	data, err := NetworkPlan(profile, options)
	if err != nil {
		t.Fatal(err)
	}
	var fields map[string]any
	if json.Unmarshal([]byte(data), &fields) != nil || strings.Contains(data, "private.invalid") {
		t.Fatalf("invalid or unredacted network plan: %q", data)
	}
	return fields
}

func TestNetworkPlanModes(t *testing.T) {
	const yaml = "port: 9999\nmixed-port: 9998\nallow-lan: true\ntun: {enable: true}\n" + sample
	plan := readPlan(t, yaml, `{"concurrent":"profile","tunEnabled":false,"systemProxy":true,"proxyPort":1024}`)
	if plan["tunEnabled"] != false || plan["systemProxy"] != true || plan["proxyPort"] != float64(1024) {
		t.Fatalf("profile changed Android's inbound settings: %v", plan)
	}
	plan = readPlan(t, yaml, `{"concurrent":"profile","systemProxy":true,"proxyPort":65535}`)
	if plan["tunEnabled"] != true || plan["systemProxy"] != true || plan["proxyPort"] != float64(65535) {
		t.Fatalf("wrong combined plan: %v", plan)
	}
	for _, invalid := range []string{
		`"tunEnabled":false`, `"systemProxy":"true"`, `"proxyPort":1023`, `"proxyPort":65536`, `"proxyPort":4567.9`,
	} {
		if _, err := NetworkPlan(yaml, `{"concurrent":"profile",`+invalid+`}`); err != errNetwork {
			t.Fatalf("invalid option %s yielded %v", invalid, err)
		}
	}
}

func TestNetworkPlanDefaults(t *testing.T) {
	// This JSON crosses the Go/Android boundary. Keep all route and switch
	// names explicit, including disabled flags and the two virtual DNS addresses.
	const defaults = `{"concurrent":"profile"}`
	want := map[string]any{
		"tunEnabled": true, "systemProxy": false, "proxyPort": float64(7890), "dnsHijack": false,
		"address": "172.19.0.1", "prefix": float64(30), "dns": "172.19.0.2",
		"address6": "fdfe:dcba:9876::1", "prefix6": float64(126), "dns6": "fdfe:dcba:9876::2",
		"mtu": float64(1500), "ipv6": true, "dnsIpv6": false, "dnsEnabled": true,
		"dnsMode": "redir-host", "concurrent": false, "sniffer": false,
		"dnsUseHosts": true, "dnsUseSystemHosts": true, "dnsRespectRules": false, "dnsPreferH3": false,
	}
	if got := readPlan(t, sample, defaults); !maps.Equal(got, want) {
		t.Fatalf("unexpected defaults: %v", got)
	}
	for _, input := range []string{
		`{"overrides":{"dnsIpv6":"on"}}`,
		patchOptions("dns: {ipv6: true}"),
	} {
		got := readPlan(t, sample+"dns: {enable: false}\n", input)
		if got["dnsEnabled"] != false || got["dnsIpv6"] != false || got["ipv6"] != true {
			t.Fatalf("AAAA preference must not enable the internal resolver: %v", got)
		}
	}
}

func TestNetworkPlanTriState(t *testing.T) {
	// Each case starts with the opposite IPv6 and AAAA choices, so that
	// inheriting a switch cannot silently mean forcing it on or off.
	for _, source := range []bool{true, false} {
		profile := sample + fmt.Sprintf("ipv6: %t\ndns: {ipv6: %t}\n", source, !source)
		for _, ip := range []string{"profile", "on", "off"} {
			for _, dns := range []string{"profile", "on", "off"} {
				switches := fmt.Sprintf(`"ipv6":%q,"dnsIpv6":%q`, ip, dns)
				wantIP := ip == "on" || ip == "profile" && source
				wantDNS := wantIP && (dns == "on" || dns == "profile" && !source)
				for _, opts := range []string{
					`{"overrides":{"enabled":true,` + switches + "}}",
					`{"concurrent":"profile","overrides":{` + switches + "}}",
				} {
					plan := readPlan(t, profile, opts)
					if plan["ipv6"] != wantIP || plan["dnsIpv6"] != wantDNS {
						t.Fatalf("profile ipv6=%t, options %s: got %v", source, opts, plan)
					}
				}
				if _, err := ValidateNetwork(profile, t.TempDir(), `{"concurrent":"profile","overrides":{`+switches+"}}"); err != nil {
					t.Fatalf("profile ipv6=%t, local %s: %v", source, switches, err)
				}
			}
		}
	}
}

func TestProfileDefaultsAndDisabledDraft(t *testing.T) {
	const profile = sample + `
ipv6: false
secret: never-export
tun: {mtu: 1472}
dns:
  enable: false
  ipv6: true
  listen: '0.0.0.0:53'
  enhanced-mode: normal
  cache-algorithm: arc
  default-nameserver: [192.0.2.1]
  nameserver: [192.0.2.2, 'tls://192.0.2.3']
  fake-ip-filter-mode: whitelist
  fake-ip-filter: ['+.lan', '*.local']
`
	data, err := ProfileDefaults(profile)
	if err != nil {
		t.Fatal(err)
	}
	var form map[string]any
	if json.Unmarshal([]byte(data), &form) != nil || strings.Contains(data, "never-export") ||
		strings.Contains(data, "自动选择") || strings.Contains(data, "127.0.0.1") {
		t.Fatal("editor leaked credentials, proxy groups or nodes")
	}
	for key, value := range map[string]any{
		"enabled": false, "ipv6": "off", "dnsEnabled": "off", "dnsIpv6": "on", "mtu": float64(1472),
		"dnsListen": "0.0.0.0:53", "dnsMode": "normal", "dnsCacheAlgorithm": "arc",
		"defaultNameserver": "192.0.2.1", "nameserver": "192.0.2.2\ntls://192.0.2.3",
		"fakeIpFilterMode": "whitelist", "fakeIpFilter": "+.lan\n*.local", "prependRules": "", "yaml": "",
	} {
		if form[key] != value {
			t.Errorf("unexpected inherited %s: got %v, want %v", key, form[key], value)
		}
	}
	// A disabled local draft may refer to a policy removed by a refresh.
	// Neither the draft nor any old global setting may affect validation.
	const legacy = `{"ipv6":"on","dnsEnabled":"on","dnsListen":"127.0.0.1:15353","mtu":3000,
	  "bypassLan":true,"prependRules":"MATCH,REJECT","dnsHijack":true,
	  "overrides":{"enabled":false,"dnsEnabled":"on","mtu":1850,"dnsListen":"127.0.0.1:1053",
	  "bypassLan":true,"prependRules":"MATCH,REJECT","yaml":"rules: ['MATCH,missing']"}}`
	o, err := readOptions(legacy)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := effectiveRaw(profile, o)
	if err != nil || raw.IPv6 || raw.DNS.Enable || raw.Tun.MTU != 1472 || o.listenAddress() != "" ||
		!slices.Equal(raw.Rule, []string{"MATCH,自动选择"}) || raw.DNS.Listen != "" {
		t.Fatal("disabled or global edits changed the effective configuration")
	}
	if _, err := ValidateNetwork(profile, t.TempDir(), legacy); err != nil {
		t.Fatal("disabled draft prevented a valid subscription update:", err)
	}
	if _, err := ValidateNetwork(profile, t.TempDir(), strings.Replace(legacy, `"enabled":false`, `"enabled":true`, 1)); err == nil {
		t.Fatal("invalid policy should fail on re-enabling the draft")
	}
}

func TestDNSHijackFollowsProfile(t *testing.T) {
	for _, tc := range []struct {
		dns, options    string
		enabled, hijack bool
	}{
		{"", `{"dnsHijack":true}`, true, true},
		{"dns: {enable: true}", `{"dnsHijack":false}`, true, false},
		{"dns: {enable: false}", `{"dnsHijack":true}`, false, false},
		{"dns: {enable: false}", `{"dnsHijack":true,"overrides":{"enabled":true,"nameserver":"192.0.2.5"}}`, false, false},
		{"dns: {enable: true}", `{"dnsHijack":true,"overrides":{"enabled":true,"dnsEnabled":"off"}}`, false, false},
		{"dns: {enable: false}", `{"dnsHijack":true,"overrides":{"enabled":true,"dnsEnabled":"on"}}`, true, true},
		{"dns: {enable: false}", `{"dnsHijack":true,"overrides":{"enabled":false,"dnsEnabled":"on"}}`, false, false},
		{"dns: {enable: true}", `{"dnsHijack":true,"tunEnabled":false,"systemProxy":true}`, true, false},
	} {
		got := readPlan(t, sample+tc.dns+"\n", tc.options)
		if got["dnsEnabled"] != tc.enabled || got["dnsHijack"] != tc.hijack {
			t.Errorf("incorrect DNS state for %q and %s: %v", tc.dns, tc.options, got)
		}
	}
}

func TestOverridePrecedence(t *testing.T) {
	profile := sample + `
ipv6: false
tcp-concurrent: true
tun: {mtu: 1450}
dns:
  enable: false
  nameserver: [192.0.2.1]
  fallback: [192.0.2.2]
  nameserver-policy:
    first.invalid: 192.0.2.3
    second.invalid: 192.0.2.4
`
	const options = `{
	  "concurrent":"off", "mtu":1400, "ipv6":"on", "dns":"192.0.2.6",
	  "overrides":{
	    "yaml":"tcp-concurrent: true\nipv6: false\ntun: {mtu: 1330}\nsniffer: {enable: true}\ndns: {ipv6: true, enable: false, nameserver-policy: {first.invalid: 192.0.2.7, last.invalid: 192.0.2.8}}",
	    "ipv6":"on", "concurrent":"profile", "sniffer":"off", "dns":"2001:db8::53", "dnsMode":"fake-ip"
	  }
	}`
	plan := readPlan(t, profile, options)
	if plan["mtu"] != float64(1330) || plan["ipv6"] != true || plan["dnsIpv6"] != true || plan["dnsEnabled"] != true ||
		plan["sniffer"] != false || plan["concurrent"] != true || plan["dnsMode"] != "fake-ip" {
		t.Fatalf("incorrect precedence: %v", plan)
	}

	t.Setenv("SKIP_SYSTEM_IPV6_CHECK", "true")
	opts, err := readOptions(options)
	if err != nil {
		t.Fatal(err)
	}
	cfg, err := parseWithNetwork(profile, t.TempDir(), opts)
	if err != nil {
		t.Fatal(err)
	}
	defer release(cfg)
	if !cfg.General.IPv6 || !cfg.DNS.IPv6 || !cfg.DNS.Enable || cfg.General.Tun.MTU != 1330 || cfg.DNS.FakeIPPool6 == nil ||
		len(cfg.DNS.NameServer) != 1 || cfg.DNS.NameServer[0].Addr != "[2001:db8::53]:53" || len(cfg.DNS.Fallback) != 0 {
		t.Fatal("core configuration differs from VPN plan or did not use IPv6 DNS")
	}
	policy := cfg.DNS.NameServerPolicy
	if len(policy) != 3 || policy[0].Domain != "first.invalid" || policy[0].NameServers[0].Addr != "192.0.2.7:53" ||
		policy[1].Domain != "second.invalid" || policy[2].Domain != "last.invalid" {
		t.Fatal("nameserver policies lost or reordered after overriding a nested key")
	}
	reset := readPlan(t, profile, patchOptions(""))
	if reset["mtu"] != float64(1450) || reset["ipv6"] != false || reset["dnsEnabled"] != false || reset["dnsMode"] != "redir-host" {
		t.Fatalf("clearing overrides failed to restore original file: %v", reset)
	}
}

func TestOverrideServices(t *testing.T) {
	const options = `{"concurrent":"profile","dnsEnabled":"off","overrides":{"sniffer":"on","dnsEnabled":"on"}}`
	o, err := readOptions(options)
	if err != nil {
		t.Fatal(err)
	}
	cfg, err := parseWithNetwork(sample+"dns: {enable: false}\n", t.TempDir(), o)
	if err != nil {
		t.Fatal(err)
	}
	defer release(cfg)
	if !cfg.DNS.Enable || !cfg.Sniffer.Enable || len(cfg.Sniffer.Sniffers) != 3 {
		t.Fatal("enabling sniffing or DNS without a profile section did not install handlers")
	}
	plan := readPlan(t, sample, `{"concurrent":"profile","dns":"::1","overrides":{"dnsEnabled":"off","dnsIpv6":"on"}}`)
	if plan["dnsEnabled"] != false || plan["dnsIpv6"] != false {
		t.Fatal("disabled DNS still active")
	}
}

func TestOverrideMappingsAndLists(t *testing.T) {
	profile := sample + `
shared: &base
  keep.invalid: 192.0.2.1
  edit.invalid: 192.0.2.2
hosts: *base
dns:
  nameserver-policy: *base
`
	settings := patchOptions(`
hosts: {edit.invalid: '2001:db8::2', add.invalid: 192.0.2.3}
proxies: [{name: New, type: http, server: private.invalid, port: 443}]
proxy-groups:
  - {name: Front, type: select, proxies: [Pool, DIRECT]}
  - {name: Pool, type: select, proxies: [New]}
rules: ["MATCH,Front"]
`)
	data, err := ValidateNetwork(profile, t.TempDir(), settings)
	if err != nil {
		t.Fatal(err)
	}
	var groups []group
	if json.Unmarshal([]byte(data), &groups) != nil || len(groups) != 3 || groups[0].Name != "Front" ||
		!slices.Equal(groups[0].Options, []string{"Pool", "DIRECT"}) || groups[1].Name != "Pool" || groups[1].Selected != "New" ||
		groups[2].Selected != "Front" || strings.Contains(data, "private.invalid") {
		t.Fatalf("invalid group preview %s", data)
	}
	o, err := readOptions(settings)
	if err != nil {
		t.Fatal(err)
	}
	o.Overrides.BypassLAN = true
	raw, err := effectiveRaw(profile, o)
	if err != nil {
		t.Fatal(err)
	}
	if raw.Hosts["edit.invalid"] != "2001:db8::2" || raw.Hosts["keep.invalid"] != "192.0.2.1" || raw.Hosts["add.invalid"] != "192.0.2.3" ||
		!slices.Equal(raw.Rule, []string{"MATCH,Front"}) || len(raw.Proxy) != 1 || raw.Proxy[0]["name"] != "New" {
		t.Fatal("expected maps to merge, explicit lists to replace, and profile rules to take precedence over LAN bypass")
	}
	if got, ok := raw.DNS.NameServerPolicy.Get("edit.invalid"); !ok || got != "192.0.2.2" {
		t.Fatal("hosts edit mutated another alias of the same mapping")
	}
}

func TestOverrideSingleTun(t *testing.T) {
	profile := sample + `
mixed-port: 7890
socks-port: 1080
listeners: [{type: tun, name: duplicate}]
external-controller: 127.0.0.1:9090
tun: {enable: true, file-descriptor: 17, mtu: 1450}
dns: {listen: '[::]:53', listen-routing-mark: 8}
`
	o, err := readOptions(patchOptions(`
tun: {mtu: 1280}
proxy-providers:
  p: {type: http, url: https://private.invalid/nodes, path: ../unsafe, size-limit: 0}
rule-providers:
  r: {type: http, behavior: domain, url: https://private.invalid/rules, path-in-bundle: ../unsafe}
`))
	if err != nil {
		t.Fatal(err)
	}
	raw, err := effectiveRaw(profile, o)
	if err != nil {
		t.Fatal(err)
	}
	if raw.Tun.MTU != 1280 || raw.Tun.Enable || raw.Tun.FileDescriptor != 0 || raw.SocksPort != 0 || raw.MixedPort != 0 ||
		len(raw.Listeners) != 0 || raw.ExternalController != "" || raw.DNS.Listen != "" || raw.DNS.ListenRoutingMark != 0 {
		t.Fatal("subscription or patch introduced a second listener")
	}
	for _, provider := range []map[string]any{raw.ProxyProvider["p"], raw.RuleProvider["r"]} {
		if provider["path"] != nil || provider["path-in-bundle"] != nil || provider["size-limit"] != 16<<20 {
			t.Fatal("patched remote provider escaped size or private-path restrictions")
		}
	}
}

func TestOverrideRejection(t *testing.T) {
	before := network
	home := t.TempDir()
	for _, patch := range []string{
		"dns: {nameserver: [172.19.0.2]}", "dns: {nameserver: ['tls://[fdfe:dcba:9876::2]']}",
		"dns: {nameserver-policy: {private.invalid: 'https://172.19.0.2/dns-query'}}",
		"not: [valid", "[]", "ipv6: true\n---\nipv6: false", "ipv6: false\nipv6: true", "dns: {ivp6: true}",
		"tun: {enable: true}", "tun: {file-descriptor: 4}", "tun: {mtu: 1279}", "mixed-port: 8888", "listeners: []",
		"external-controller: private.invalid", "dns: {listen: '[::]:53'}", "dns: {enable: true, nameserver: []}",
		"rules: ['MATCH,private.invalid']", "proxy-groups: [{type: select, name: X, proxies: [private.invalid]}]",
		"proxy-providers: {p: {type: file, path: private.invalid}}",
		"rule-providers: {p: {type: http, url: 'http://private.invalid/test'}}",
	} {
		data, err := ValidateNetwork(sample, home, patchOptions(patch))
		if err == nil || data != "" || strings.Contains(err.Error(), "private.invalid") || !reflect.DeepEqual(network, before) || active != nil {
			t.Errorf("invalid patch accepted, leaked or changed active settings %q: %q %v", patch, data, err)
		}
	}
	for _, bad := range []string{
		`"ipv6":"yes"`, `"dnsIpv6":"active"`, `"dns":"::"`, `"dns":"ff02::1"`, `"dns":"fdfe:dcba:9876::2"`,
		`"dns":"::ffff:172.19.0.2"`, `"dns":"fe80::1%eth0"`, `"dnsMode":"bad"`, `"mtu":9001`,
	} {
		settings := `{"concurrent":"profile","overrides":{` + bad + "}}"
		if _, err := NetworkPlan(sample, settings); err == nil || ConfigureNetwork(settings) == nil || !reflect.DeepEqual(network, before) {
			t.Errorf("invalid options changed settings: %s", bad)
		}
	}
}
