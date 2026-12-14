package mobilecore

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"

	"go.yaml.in/yaml/v3"
)

func TestNormalizeFullProfiles(t *testing.T) {
	const provider = `
proxy-providers:
  nodes:
    type: inline
    payload:
      - {name: Local, type: socks5, server: 127.0.0.1, port: 1080}
`
	const merged = `
extra: &nodes
  proxies:
    - {name: Local, type: socks5, server: 127.0.0.1, port: 1080}
<<: *nodes
rules: ["MATCH,Local"]
`
	const desktop = "# Preserve the original file and its desktop fields.\n" + sample + `
mixed-port: 7890
external-controller: 0.0.0.0:9090
secret: synthetic-example
external-ui: /path/only-on-desktop
dns:
  enable: false
  nameserver-policy:
    +.example.invalid: [1.1.1.1]
    +.sample.invalid: [223.5.5.5]
tun: {enable: true}
`
	const profileJSON = `{"proxies":[{"name":"Local","type":"socks5","server":"127.0.0.1","port":1080}]}`
	for _, tc := range []struct {
		name      string
		body      string
		canonical string
	}{
		{"Clash YAML", sample, sample},
		{"desktop configuration and ordered DNS policy", desktop, desktop},
		{"inline provider only", provider, provider},
		{"inherited YAML nodes", merged, merged},
		{"Mihomo JSON object", profileJSON, profileJSON},
		{"UTF-8 BOM and Windows line endings", "\uFEFF" + strings.ReplaceAll(sample, "\n", "\r\n"), strings.ReplaceAll(sample, "\n", "\r\n")},
		{"Base64-encoded complete profile", base64.RawStdEncoding.EncodeToString([]byte(sample)), sample},
	} {
		t.Run(tc.name, func(t *testing.T) {
			normalized, err := NormalizeSubscription(tc.body)
			if err != nil || normalized != tc.canonical {
				t.Fatalf("expected byte-faithful profile, error=%v", err)
			}
			groups, err := Validate(normalized, t.TempDir())
			if err != nil {
				t.Fatalf("Mihomo could not load the normalized profile: %v", err)
			}
			var selectors []group
			if json.Unmarshal([]byte(groups), &selectors) != nil ||
				!slices.ContainsFunc(selectors, func(g group) bool { return slices.Contains(g.Options, "Local") }) {
				t.Fatal("the normalized profile lost its proxy")
			}
		})
	}
}

func TestNormalizeNodeLists(t *testing.T) {
	const links = `# Example subscription
vless://01234567-89ab-4def-8123-456789abcdef@192.0.2.1:443?security=tls&type=ws&host=example.invalid&path=%2Fws#TLS-WS
trojan://demo@192.0.2.2:443?sni=example.invalid#Trojan
ss://YWVzLTEyOC1nY206ZGVtbw@192.0.2.3:8388#Shadowsocks
hy2://demo@192.0.2.4:443?sni=example.invalid#Hysteria
socks5://192.0.2.5:1080#SOCKS
`
	const yamlList = `- {name: Local, type: socks5, server: 127.0.0.1, port: 1080}`
	const jsonList = `[{"name":"Local","type":"socks5","server":"127.0.0.1","port":1080}]`
	const jsonLinks = `["socks5://192.0.2.5:1080#SOCKS", "https://example.invalid/download?token=synthetic"]`
	const mixed = "unsupported://link\n" + links + "ss://\n"
	wrapped := base64.URLEncoding.EncodeToString([]byte(links))
	wrapped = wrapped[:30] + "\r\n   " + wrapped[30:60] + "\n" + wrapped[60:]
	for _, tc := range []struct {
		name string
		body string
		want []string
	}{
		{"YAML node array", yamlList, []string{"socks5"}},
		{"JSON node array", jsonList, []string{"socks5"}},
		{"JSON share-link array", jsonLinks, []string{"socks5"}},
		{"plain links with comments", links, []string{"vless", "trojan", "ss", "hysteria2", "socks5"}},
		{"mixed supported and unknown schemes", mixed, []string{"vless", "trojan", "ss", "hysteria2", "socks5"}},
		{"standard Base64", base64.StdEncoding.EncodeToString([]byte(links)), []string{"vless", "trojan", "ss", "hysteria2", "socks5"}},
		{"unpadded URL-safe Base64", base64.RawURLEncoding.EncodeToString([]byte(links)), []string{"vless", "trojan", "ss", "hysteria2", "socks5"}},
		{"wrapped URL-safe Base64", wrapped, []string{"vless", "trojan", "ss", "hysteria2", "socks5"}},
		{"VMess JSON share link", "vmess://" + base64.StdEncoding.EncodeToString([]byte(`{"ps":"VMess","add":"192.0.2.6","port":443,"id":"01234567-89ab-4def-8123-456789abcdef","aid":0,"net":"tcp","tls":"tls"}`)), []string{"vmess"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			normalized, err := NormalizeSubscription(tc.body)
			if err != nil {
				t.Fatal(err)
			}
			nodes := readSubscriptionNodes(t, normalized)
			var got []string
			for _, node := range nodes {
				kind, _ := node["type"].(string)
				got = append(got, kind)
			}
			if !slices.Equal(got, tc.want) {
				t.Fatalf("protocols got %v, want %v", got, tc.want)
			}
			if _, err := Validate(normalized, t.TempDir()); err != nil {
				t.Fatalf("Mihomo rejected the generated node profile: %v", err)
			}
		})
	}
}

func TestNormalizeGeneratedNamesAndProxyTLS(t *testing.T) {
	const body = `socks5://192.0.2.1:1080#DIRECT
ss://YWVzLTEyOC1nY206ZGVtbw@192.0.2.2:8388
socks5://192.0.2.3:1080#tokyo
socks5://192.0.2.4:1080#tokyo
socks5://192.0.2.5:1080#tokyo-01
https://demo:demo@192.0.2.6:443/#TLS
`
	profile, err := NormalizeSubscription(body)
	if err != nil {
		t.Fatal(err)
	}
	nodes := readSubscriptionNodes(t, profile)
	want := []string{"DIRECT (2)", "192.0.2.2", "tokyo", "tokyo-01", "tokyo-01 (2)", "TLS"}
	if len(nodes) != len(want) {
		t.Fatalf("got %d nodes", len(nodes))
	}
	for i, name := range want {
		if nodes[i]["name"] != name {
			t.Errorf("node %d name = %v, want %s", i, nodes[i]["name"], name)
		}
	}
	if nodes[5]["tls"] != true || nodes[5]["skip-cert-verify"] != false {
		t.Fatal("generated HTTPS proxy must verify its certificate")
	}
	if _, err := Validate(profile, t.TempDir()); err != nil {
		t.Fatal(err)
	}
}

func TestNormalizeNodeListPreservesRealityShortID(t *testing.T) {
	const body = `
- name: Reality
  type: vless
  server: 192.0.2.1
  port: 443
  uuid: 01234567-89ab-4def-8123-456789abcdef
  tls: true
  servername: edge.invalid
  client-fingerprint: chrome
  reality-opts:
    public-key: BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc
    short-id: 00001234
`
	encoded, err := NormalizeSubscription(body)
	if err != nil {
		t.Fatal(err)
	}
	nodes := readSubscriptionNodes(t, encoded)
	opts, _ := nodes[0]["reality-opts"].(map[string]any)
	if opts["short-id"] != "00001234" {
		t.Fatal("numeric-looking REALITY short ID lost leading zeroes")
	}
}

func TestRejectUnusableSubscriptionBodies(t *testing.T) {
	for _, tc := range []struct {
		name string
		body string
		err  error
	}{
		{"empty", " \r\n", errSubscriptionEmpty},
		{"zero nodes", "proxies: []", errSubscriptionEmpty},
		{"empty node array", "[]", errSubscriptionEmpty},
		{"HTML error page", "<!doctype html>\n<html>Sign in</html>", errSubscriptionFormat},
		{"JSON API error", `{"success":false,"token":"example-credential"}`, errSubscriptionFormat},
		{"foreign outbound schema", `{"outbounds":[{"protocol":"vless"}]}`, errSubscriptionFormat},
		{"rules-only provider", "payload:\n  - DOMAIN,example.invalid", errSubscriptionFormat},
		{"referral URL is not a proxy", "https://example.invalid:443/subscribe", errSubscriptionFormat},
		{"unknown share protocol", "unknown://example.invalid", errSubscriptionFormat},
		{"malformed VLESS", "vless://invalid%2f", errSubscriptionInvalid},
		{"wrong YAML node type", "proxies: 123", errSubscriptionInvalid},
		{"duplicate YAML key", sample + "\nproxies: []\n", errSubscriptionInvalid},
		{"multiple YAML documents", sample + "\n---\nproxies: []\n", errSubscriptionInvalid},
		{"malformed node array", "[{name: MissingType}]", errSubscriptionInvalid},
		{"payload over maximum size", strings.Repeat("x", maxSubscriptionBytes+1), errSubscriptionTooLarge},
	} {
		t.Run(tc.name, func(t *testing.T) {
			profile, err := NormalizeSubscription(tc.body)
			if profile != "" || !errors.Is(err, tc.err) {
				t.Errorf("error = %v, want %v", err, tc.err)
			}
		})
	}
}

func readSubscriptionNodes(t *testing.T, profile string) []map[string]any {
	t.Helper()
	var parsed subscriptionNodes
	if err := yaml.Unmarshal([]byte(profile), &parsed); err != nil {
		t.Fatal(err)
	}
	return parsed.Proxies
}

func TestNormalizeProfileBySource(t *testing.T) {
	const local = "rules: [\"MATCH,DIRECT\"]"
	got, err := NormalizeProfile(local, false)
	if err != nil || got != local {
		t.Fatalf("lost local direct-only profile: %v", err)
	}
	if _, err = NormalizeProfile(local, true); err == nil {
		t.Fatal("empty subscription accepted")
	}
	const full = `{"proxies":[{"name":"\ud83c\uddf8\ud83c\uddec 上海 \\ud83c\\uddf8","type":"socks5","server":"127.0.0.1","port":1080}]}`
	got, err = NormalizeSubscription(full)
	if err != nil {
		t.Fatal(err)
	}
	if name := readSubscriptionNodes(t, got)[0]["name"]; name != `🇸🇬 上海 \ud83c\uddf8` {
		t.Fatal("JSON escape changed")
	}
	if _, err = NormalizeSubscription(strings.Replace(full, `"type":`, `"name":"dup","type":`, 1)); err == nil {
		t.Fatal("duplicate JSON key accepted")
	}
}

func TestCleanStandaloneSubscriptionsOnly(t *testing.T) {
	const bad = "proxies: [{name: Broken, type: unsupported}, {name: Zero, type: socks5, server: 127.0.0.1, port: 0}, {name: Good, type: socks5, server: 127.0.0.1, port: 1080}]"
	got, err := NormalizeSubscription(bad)
	if err != nil {
		t.Fatal(err)
	}
	if proxies := readSubscriptionNodes(t, got); len(proxies) != 1 || proxies[0]["name"] != "Good" {
		t.Fatal("invalid nodes not filtered")
	}
	complete := bad + "\nrules: [\"MATCH,Broken\"]"
	got, err = NormalizeSubscription(complete)
	if err != nil || got != complete {
		t.Fatal("rewrote or dropped references from a complete profile")
	}
	if _, err = Validate(got, t.TempDir()); err == nil {
		t.Fatal("Mihomo accepted invalid profile")
	}
	for _, invalid := range []string{"socks5://127.0.0.1:0#bad", "socks5://127.0.0.1:65536#bad", "socks5://127.0.0.1:1080#valid\n---\nrules: [MATCH,DIRECT]", "socks5://127.0.0.1:1080\n<html>error</html>"} {
		if got, err = NormalizeSubscription(invalid); err == nil || got != "" {
			t.Fatal("partially invalid response accepted")
		}
	}
}
