package mobilecore

import (
	"reflect"
	"strings"
	"testing"

	"go.yaml.in/yaml/v3"
)

func TestPrepareConcordProfile(t *testing.T) {
	const profile = `
mode: direct
ipv6: true
allow-lan: true
mixed-port: 9999
port: 9998
bind-address: "*"
external-controller: 0.0.0.0:9000
geo-auto-update: true
geox-url:
  mmdb: https://example.test/Country.mmdb
  asn: https://example.test/ASN.mmdb
  geosite: https://example.test/GeoSite.dat
listeners:
  - {type: socks, port: 9990}
mitm: {enable: true}
modules: [{url: https://example.test/module}]
tun: {enable: true, auto-route: true, dns-hijack: ["9.9.9.9:5353"], mtu: 1400}
dns:
  enable: true
  ipv6: true
  enhanced-mode: fake-ip
  listen: 0.0.0.0:5353
  nameserver: [223.5.5.5]
  nameserver-policy:
    "test.example": ["https://dns.example.test/query"]
    "+.example": ["9.9.9.9"]
proxies: [{name: Example, type: socks5, server: 192.0.2.100, port: 1080}]
proxy-providers:
  Subscription: {type: http, url: https://example.test/sub, path: ../other.yaml}
proxy-groups:
  - {name: Route, type: select, proxies: [Example]}
sub-rules: {private: ["SRC-GEOIP,private,DIRECT"]}
rules: ["GEOIP,private,DIRECT,no-resolve", "GEOIP,CN,DIRECT", "MATCH,Route"]
`
	got, err := PrepareConcordProfile(profile, `{"SystemProxy":true,"ProxyPort":8911,"DNSHijack":true,"Overrides":{"DNSIPv6":"off","DNSListen":"127.0.0.1:5353","PrependRules":"DOMAIN,saved.example,Route"}}`, "rule")
	if err != nil {
		t.Fatal(err)
	}
	var values map[string]any
	if err = yaml.Unmarshal([]byte(got), &values); err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{"port", "external-controller", "mitm", "modules", "listeners"} {
		if _, ok := values[key]; ok {
			t.Fatalf("downloaded profile can set %s", key)
		}
	}
	if values["mode"] != "rule" || values["ipv6"] != true || values["mixed-port"] != 8911 ||
		values["allow-lan"] != false || values["bind-address"] != "127.0.0.1" || values["geo-auto-update"] != false {
		t.Fatalf("unexpected Android runtime settings: %v", values)
	}
	if !reflect.DeepEqual(values["geox-url"], map[string]any{"mmdb": "", "asn": "", "geosite": ""}) {
		t.Fatalf("engine can fetch geo resources without Lgclash's selected proxy: %v", values["geox-url"])
	}
	dns := values["dns"].(map[string]any)
	if dns["ipv6"] != false || dns["listen"] != "127.0.0.1:5353" || dns["enhanced-mode"] != "fake-ip" ||
		!reflect.DeepEqual(dns["nameserver"], []any{"223.5.5.5"}) ||
		len(dns["nameserver-policy"].(map[string]any)) != 2 {
		t.Fatalf("unexpected DNS: %v", dns)
	}
	tun := values["tun"].(map[string]any)
	if tun["enable"] != false || tun["auto-route"] != false || !reflect.DeepEqual(tun["dns-hijack"], []any{"any:53"}) {
		t.Fatalf("unexpected TUN: %v", tun)
	}
	provider := values["proxy-providers"].(map[string]any)["Subscription"].(map[string]any)
	if provider["path"] != nil || provider["size-limit"] != 16<<20 {
		t.Fatalf("unexpected provider: %v", provider)
	}
	if rules := values["rules"]; !reflect.DeepEqual(rules, []any{"DOMAIN,saved.example,Route", "GEOIP,LAN,DIRECT,no-resolve", "GEOIP,CN,DIRECT", "MATCH,Route"}) {
		t.Fatalf("unexpected rules: %v", rules)
	}
	if rules := values["sub-rules"].(map[string]any)["private"]; !reflect.DeepEqual(rules, []any{"SRC-GEOIP,LAN,DIRECT"}) {
		t.Fatalf("unexpected private rule: %v", rules)
	}
	global := values["proxy-groups"].([]any)[1].(map[string]any)
	if global["name"] != "GLOBAL" || !reflect.DeepEqual(global["proxies"], []any{"Route", "Example", "DIRECT", "REJECT"}) ||
		!reflect.DeepEqual(global["use"], []any{"Subscription"}) || global["empty-fallback"] != "REJECT" {
		t.Fatalf("unexpected GLOBAL: %v", global)
	}
}

func TestConcordProviderOnlyProfile(t *testing.T) {
	const providers = `
proxy-providers:
  B: {type: http, url: https://example.test/b}
  A: {type: http, url: https://example.test/a}
dns: {enable: false, listen: "0.0.0.0:5380"}
`
	got, err := PrepareConcordProfile(providers, `{"DNSHijack":true}`, "global")
	if err != nil {
		t.Fatal(err)
	}
	var values map[string]any
	if err = yaml.Unmarshal([]byte(got), &values); err != nil {
		t.Fatal(err)
	}
	global := values["proxy-groups"].([]any)[0].(map[string]any)
	if global["name"] != "GLOBAL" || global["proxies"] != nil || global["empty-fallback"] != "REJECT" ||
		!reflect.DeepEqual(global["use"], []any{"A", "B"}) {
		t.Fatalf("provider-only GLOBAL can bypass the proxy: %v", global)
	}
	dns := values["dns"].(map[string]any)
	tun := values["tun"].(map[string]any)
	if values["mixed-port"] != nil || dns["listen"] != "" || !reflect.DeepEqual(tun["dns-hijack"], []any{}) {
		t.Fatalf("downloaded profile opened a listener: %v", values)
	}
}

func TestConcordPreservesDeclaredGlobal(t *testing.T) {
	const profile = `
proxies: [{name: Example, type: socks5, server: 192.0.2.100, port: 1080}]
proxy-groups: [{name: GLOBAL, type: select, proxies: [Example, REJECT]}]
`
	got, err := PrepareConcordProfile(profile, "{}", "direct")
	if err != nil {
		t.Fatal(err)
	}
	var values map[string]any
	if err = yaml.Unmarshal([]byte(got), &values); err != nil {
		t.Fatal(err)
	}
	groups := values["proxy-groups"].([]any)
	if len(groups) != 1 || values["mode"] != "direct" {
		t.Fatalf("explicit profile was modified: %v", values)
	}
	global := groups[0].(map[string]any)
	if !reflect.DeepEqual(global["proxies"], []any{"Example", "REJECT"}) {
		t.Fatalf("explicit selection was modified: %v", global)
	}
}

func TestPrepareConcordResourceRoute(t *testing.T) {
	const input = `
proxies:
  - {name: REJECT, type: direct}
  - {name: Example, type: socks5, server: 192.0.2.100, port: 1080}
proxy-groups:
  - {name: GLOBAL, type: select, proxies: [Example]}
  - {name: Existing, type: select, include-all-proxies: true}
rules: ["MATCH,DIRECT"]
`
	const nonce = "5e2d7d93eedb879d36b3469a6c4be8c5"
	const password = "24ac3c9ce903a511fbfb9eb641cad90c"
	const group = "lgclash-resource-" + nonce
	const reject = "REJECT-DROP"
	prepared, err := PrepareConcordProfile(input, `{"SystemProxy":true,"ProxyPort":8911}`, "rule")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := PrepareConcordResourceRoute(prepared, 8911, nonce, password); err == nil {
		t.Fatal("resource listener can reuse the public proxy port")
	}
	routed, err := PrepareConcordResourceRoute(prepared, 42115, nonce, password)
	if err != nil {
		t.Fatal(err)
	}
	var profile concordProfile
	if err := yaml.Unmarshal([]byte(routed), &profile); err != nil {
		t.Fatal(err)
	}
	want := concordListener{
		Name: group, Type: "http", Listen: "127.0.0.1", Port: 42115, Proxy: group,
		Users: []map[string]string{{"username": resourceUsername, "password": password}},
	}
	if profile.MixedPort != 8911 || !reflect.DeepEqual(profile.Listeners, []concordListener{want}) {
		t.Fatalf("listener binding or authentication changed: %+v", profile.Listeners)
	}
	if len(profile.Proxies) != 2 || len(profile.Groups) != 3 || profile.Groups[0]["name"] != "GLOBAL" ||
		profile.Groups[1]["name"] != "Existing" || profile.Groups[2]["name"] != group {
		t.Fatalf("resource route changed normal groups: %+v", profile.Groups)
	}
	selector := profile.Groups[2]
	if selector["hidden"] != true || selector["include-all"] != true || selector["empty-fallback"] != reject ||
		selector["default-selected"] != reject || !reflect.DeepEqual(selector["proxies"], []any{reject}) ||
		!strings.HasPrefix(selector["exclude-type"].(string), "Direct|Compatible|") {
		t.Fatalf("resource route cannot fail closed: %+v", selector)
	}
}
