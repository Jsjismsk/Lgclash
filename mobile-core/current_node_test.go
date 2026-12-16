package mobilecore

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

func TestDashboardNode(t *testing.T) {
	const profile = `
proxies:
  - {name: A, type: socks5, server: 127.0.0.1, port: 1080}
  - {name: B, type: socks5, server: 127.0.0.1, port: 1081}
proxy-groups:
  - {name: First, type: select, proxies: [B]}
  - {name: Hidden, type: select, hidden: true, proxies: [A, B]}
  - {name: Default, type: select, proxies: [Hidden, DIRECT]}
  - {name: Balanced, type: load-balance, proxies: [A, B], url: "https://example.invalid"}
rules: ["DOMAIN,example.invalid,First", "MATCH,Default"]
`
	cfg, err := parseProfile(profile, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer release(cfg)
	for mode, want := range map[string]string{"rule": "A", "global": "B", "direct": "DIRECT"} {
		if got := ResolveDashboardNode(cfg.Proxies, cfg.defaultTarget, mode); got.Name != want {
			t.Errorf("mode %s: got %+v, want %s", mode, got, want)
		}
	}
	selector := cfg.Proxies["Hidden"].Adapter().(interface{ Set(string) error })
	if err := selector.Set("B"); err != nil {
		t.Fatal(err)
	}
	if got := ResolveDashboardNode(cfg.Proxies, cfg.defaultTarget, "rule"); got.Name != "B" {
		t.Fatalf("did not follow the changed selection: %+v", got)
	}
	if !ResolveDashboardNode(cfg.Proxies, "Balanced", "rule").Balanced {
		t.Fatal("a load balancer has no fixed node")
	}
	if DashboardStats("rule") != "{}" {
		t.Fatal("a disconnected session must not retain a selected node")
	}
	active = cfg
	defer func() { active = nil }()
	var sample struct {
		CurrentNode nodeSelection
		UpTotal     *int64
		DownTotal   *int64
	}
	if err := json.Unmarshal([]byte(DashboardStats("rule")), &sample); err != nil ||
		sample.CurrentNode.Name != "B" || sample.UpTotal == nil || sample.DownTotal == nil {
		t.Fatalf("invalid compact stats: %+v, %v", sample, err)
	}
}

// Keep a reproducible large-profile comparison separate from correctness
// tests. It exercises the last entry, not the first match in the selector.
func BenchmarkDashboardNode(b *testing.B) {
	var profile strings.Builder
	profile.WriteString("proxies:\n")
	for i := range 1500 {
		fmt.Fprintf(&profile, "  - {name: Node-%04d, type: socks5, server: 127.0.0.1, port: 1080}\n", i)
	}
	profile.WriteString("proxy-groups:\n" +
		"  - {name: Inner, type: select, include-all-proxies: true}\n" +
		"  - {name: Outer, type: select, proxies: [Inner]}\n" +
		"rules: [\"MATCH,Outer\"]\n")
	cfg, err := parseProfile(profile.String(), b.TempDir())
	if err != nil {
		b.Fatal(err)
	}
	defer release(cfg)
	if err := cfg.Proxies["Inner"].Adapter().(interface{ Set(string) error }).Set("Node-1499"); err != nil {
		b.Fatal(err)
	}
	if got := ResolveDashboardNode(cfg.Proxies, cfg.defaultTarget, "rule").Name; got != "Node-1499" {
		b.Fatalf("unexpected selected node %q", got)
	}
	b.Run("FullGroups", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			cfg.groupsJSON()
		}
	})
	b.Run("SelectedRoute", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			_, _ = json.Marshal(ResolveDashboardNode(cfg.Proxies, cfg.defaultTarget, "rule"))
		}
	})
}
