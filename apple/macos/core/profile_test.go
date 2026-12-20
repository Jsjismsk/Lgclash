package main

import (
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"go.yaml.in/yaml/v3"
)

const selectorFixture = `
proxies:
  - {name: A, type: socks5, server: 127.0.0.1, port: 18081}
  - {name: B, type: socks5, server: 127.0.0.1, port: 18082}
proxy-groups:
  - {name: Route, type: select, include-all: true, proxies: [DIRECT]}
rules:
  - MATCH,Route
`

func TestProbeOnlyProfile(t *testing.T) {
	root, err := parseProfile([]byte(selectorFixture + `
mixed-port: 9000
tun: {enable: true}
external-controller: 0.0.0.0:9001
dns: {enable: true, listen: "0.0.0.0:9002", nameserver: [system]}
proxy-providers:
  remote: {type: http, url: https://unused.invalid/nodes}
  local:
    type: inline
    path: ../cache
    health-check: {enable: true}
    payload: [{name: C, type: socks5, server: 127.0.0.1, port: 18083}]
`))
	if err != nil {
		t.Fatal(err)
	}
	prepared, err := prepareProfile(root, 0, "rule")
	if err != nil {
		t.Fatal(err)
	}
	config, err := parseProfile(prepared)
	if err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{"mixed-port", "tun", "external-controller", "rules"} {
		if field(config, key) != nil {
			t.Fatalf("probe-only profile kept %s", key)
		}
	}
	if dns := field(config, "dns"); field(dns, "listen") != nil || field(dns, "nameserver") == nil {
		t.Fatal("expected resolver settings without a DNS listener")
	}
	providers := field(config, "proxy-providers")
	remote, local := field(providers, "remote"), field(providers, "local")
	if remote != nil || local == nil ||
		field(local, "health-check") != nil || field(local, "path") != nil || field(local, "payload") == nil {
		t.Fatal("expected local provider data only")
	}
}

func TestProfileSelections(t *testing.T) {
	path := filepath.Join(t.TempDir(), "selection.json")
	for _, test := range []struct {
		name, saved, global, group string
	}{
		{"first connection", "", "Route", "A"},
		{"reconnect", `{"Route":"B"}`, "Route", "B"},
		{"explicit direct", `{"Route":"DIRECT"}`, "Route", "DIRECT"},
		{"explicit global direct", `{"GLOBAL":"DIRECT"}`, "DIRECT", "A"},
		{"independent choices", `{"GLOBAL":"A","Route":"B"}`, "A", "B"},
		{"removed proxy", `{"Route":"Removed","GLOBAL":"Removed"}`, "Route", "A"},
		{"corrupt cache", `{"Route":`, "Route", "A"},
	} {
		t.Run(test.name, func(t *testing.T) {
			root, err := parseProfile([]byte(selectorFixture))
			if err != nil {
				t.Fatal(err)
			}
			if test.saved != "" {
				if err := os.WriteFile(path, []byte(test.saved), 0600); err != nil {
					t.Fatal(err)
				}
			}
			want := map[string]string{"GLOBAL": test.global, "Route": test.group}
			if got := planRoutes(root, path).picks; !maps.Equal(got, want) {
				t.Fatalf("got %v, want %v", got, want)
			}
		})
	}
}

func TestPreserveExplicitRouting(t *testing.T) {
	for _, fields := range []string{
		"proxies: [DIRECT, A]",
		"proxies: [DIRECT], include-all: true, default-selected: DIRECT",
		"proxies: [DIRECT], include-all: true, filter: B",
		"proxies: [DIRECT], include-all: true, exclude-type: Socks5",
	} {
		root, err := parseProfile([]byte(strings.Replace(selectorFixture, "include-all: true, proxies: [DIRECT]", fields, 1)))
		if err != nil {
			t.Fatal(err)
		}
		if picks := planRoutes(root, "").picks; picks["Route"] != "" {
			t.Fatalf("overrode %s with %v", fields, picks)
		}
	}
	root, err := parseProfile([]byte(strings.ReplaceAll(selectorFixture, "Route", "GLOBAL")))
	if err != nil {
		t.Fatal(err)
	}
	if picks := planRoutes(root, "").picks; len(picks) != 0 {
		t.Fatalf("overrode a declared GLOBAL group: %v", picks)
	}
}

func TestMissingRulesAndPrivateRoutes(t *testing.T) {
	profile, _, _ := strings.Cut(selectorFixture, "rules:")
	root, err := parseProfile([]byte(profile))
	if err != nil {
		t.Fatal(err)
	}
	addDefaultRouting(root)
	var routes profileRoutes
	if err := root.Decode(&routes); err != nil || !slices.Equal(routes.Rules, []string{"MATCH,GLOBAL"}) ||
		planRoutes(root, "").picks["Route"] != "A" {
		t.Fatalf("group-only profile was not routed: %+v %v", routes, err)
	}
	setField(root, "rules", []string{"GEOIP,private,DIRECT,no-resolve", "GEOIP,CN,DIRECT", "MATCH,Route"})
	setField(root, "sub-rules", map[string][]string{"local": {"SRC-GEOIP,private,DIRECT"}})
	prepared, err := prepareProfile(root, 17897, "rule")
	if err != nil {
		t.Fatal(err)
	}
	var applied struct {
		Rules    []string            `yaml:"rules"`
		SubRules map[string][]string `yaml:"sub-rules"`
	}
	if err := yaml.Unmarshal(prepared, &applied); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(applied.Rules, []string{"GEOIP,LAN,DIRECT,no-resolve", "GEOIP,CN,DIRECT", "MATCH,Route"}) ||
		!slices.Equal(applied.SubRules["local"], []string{"SRC-GEOIP,LAN,DIRECT"}) {
		t.Fatalf("unexpected private routing: %+v", applied)
	}
}

func TestMacRuleSetAndChain(t *testing.T) {
	raw := strings.Replace(selectorFixture, "  - MATCH,Route", "  - RULESET,Ads,REJECT\n  - MATCH,Route", 1) + "ruleset: {Ads: ['DOMAIN,example.org']}\n"
	merged, err := mergeOverrideInput(strings.NewReader("{\"enabled\":true,\"chain\":[\"B\",\"A\"]}\n" + raw))
	if err != nil {
		t.Fatal(err)
	}
	doc, err := parseProfile(merged)
	if err != nil {
		t.Fatal(err)
	}
	for _, port := range []int{0, 17897} {
		body, err := prepareProfile(doc, port, "rule")
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(body), "dialer-proxy: B") {
			t.Fatalf("chain missing for port %d", port)
		}
		if port > 0 && !strings.Contains(string(body), "RULE-SET,Ads,REJECT") {
			t.Fatal("ruleset missing")
		}
		if port == 0 && strings.Contains(string(body), "RULE-SET,Ads") {
			t.Fatal("rules reached probe mode")
		}
	}
}
