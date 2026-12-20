package mobilecore

import (
	"encoding/json"
	"net"
	"strings"
	"testing"
)

func TestRuleSetDialects(t *testing.T) {
	for _, body := range []string{
		"rule-providers: {ads: {type: inline, behavior: classical, payload: ['DOMAIN,block.invalid']}}",
		"ruleset: {ads: ['DOMAIN,block.invalid']}",
		"rule-sets: [{name: ads, payload: ['DOMAIN,block.invalid']}]",
		"rulesets: {ads: 'https://assets.invalid/ads.list'}",
		"rule-set: {ads: {url: 'https://assets.invalid/ads.mrs', behavior: domain}}",
	} {
		cfg := strings.Replace(sample, "  - MATCH,自动选择", "  - RULESET,ads,REJECT\n  - MATCH,自动选择", 1) + body
		raw, err := sanitized(cfg)
		if err != nil || raw.Rule[0] != "RULE-SET,ads,REJECT" || raw.RuleProvider["ads"] == nil {
			t.Fatalf("%v %s", err, body)
		}
		if _, err := Validate(cfg, t.TempDir()); err != nil {
			t.Fatalf("%v %s", err, body)
		}
	}
	cfg := strings.Replace(sample, "MATCH,自动选择", "RULE-SET,https://assets.invalid/geoip/sample.mrs,REJECT,no-resolve", 1)
	raw, err := sanitized(cfg)
	if err != nil || len(raw.RuleProvider) != 1 || strings.Contains(raw.Rule[0], "https:") {
		t.Fatalf("URL shorthand: %v", err)
	}
	for _, p := range raw.RuleProvider {
		if p["format"] != "mrs" || p["behavior"] != "ipcidr" {
			t.Fatal(p)
		}
	}
}

func TestRuleSourceIsolation(t *testing.T) {
	base := sample + "rule-providers: {ads: {type: http, url: 'https://old.invalid/ads', behavior: domain, header: {Authorization: [secret]}}}"
	data := `{"enabled":true,"ruleSources":[{"name":"ads","behavior":"ipcidr","format":"mrs","url":"https://mirror.invalid/ads.mrs","interval":3600,"target":"REJECT","noResolve":true},{"name":"sites","behavior":"domain","payload":"+.example.org","target":"DIRECT"}]}`
	merged, err := MergeProfileOverrides(base, data)
	if err != nil || strings.Contains(merged, "secret") || strings.Contains(merged, "old.invalid") {
		t.Fatalf("replacement leaked old provider: %v", err)
	}
	opts, err := readOptions(`{"overrides":` + data + "}")
	if err != nil {
		t.Fatal(err)
	}
	android, err := effectiveRaw(base, opts)
	if err != nil {
		t.Fatal(err)
	}
	mac, err := sanitized(merged)
	if err != nil {
		t.Fatal(err)
	}
	want := "RULE-SET,ads,REJECT,no-resolve|RULE-SET,sites,DIRECT|MATCH,自动选择"
	if strings.Join(android.Rule, "|") != want || strings.Join(mac.Rule, "|") != want {
		t.Fatal(android.Rule, mac.Rule)
	}
	if _, err := Validate(merged, t.TempDir()); err != nil {
		t.Fatal(err)
	}
	catalog, err := RouteCatalog(base)
	if err != nil || strings.Contains(catalog, "secret") || strings.Contains(catalog, "old.invalid") || !strings.Contains(catalog, "ads") {
		t.Fatalf("unsafe catalog: %v", err)
	}
}

func TestInvalidRouteEdits(t *testing.T) {
	for _, e := range []profileOverrides{
		{Chain: []string{"Local"}}, {Chain: []string{"Local", "Local"}}, {Chain: []string{"Local", "Gone"}},
		{RuleSources: []ruleSource{{Name: "X", Behavior: "classical", Format: "mrs", URL: "https://x.invalid", Interval: 3600, Target: "DIRECT"}}},
		{RuleSources: []ruleSource{{Name: "X", Behavior: "domain", Format: "yaml", URL: "http://x.invalid", Interval: 3600, Target: "DIRECT"}}},
		{RuleSources: []ruleSource{{Name: "X", Behavior: "domain", Format: "yaml", URL: "https://name:secret@x.invalid", Interval: 3600, Target: "DIRECT"}}},
		{RuleSources: []ruleSource{{Name: "X", Behavior: "domain", Payload: "example.org", Target: "DIRECT,REJECT"}}},
		{RuleSources: []ruleSource{{Name: "X", Behavior: "domain", Payload: "example.org"}}},
	} {
		e.Enabled = true
		encoded, _ := json.Marshal(e)
		if _, err := MergeProfileOverrides(sample, string(encoded)); err == nil || strings.Contains(err.Error(), "secret") {
			t.Errorf("unexpected edit result: %v", err)
		}
	}
}

func TestLANBoundary(t *testing.T) {
	p, ok := privateNetwork("192.168.4.6/24")
	if !ok {
		t.Fatal("LAN missing")
	}
	for _, ip := range []string{"0.0.0.0/0", "127.0.0.1/8", "203.0.113.2/24", "10.2.1.1/0", "fc00::/64", "::/0", "bad", "169.254.4.1/16"} {
		if _, ok := privateNetwork(ip); ok {
			t.Fatal(ip)
		}
	}
	for host, allowed := range map[string]bool{"192.168.4.77": true, "192.168.5.6": false, "10.2.3.8": false, "127.0.0.1": false} {
		if allowedPeer(p, &net.TCPAddr{IP: net.ParseIP(host), Port: 54321}) != allowed {
			t.Fatal(host)
		}
	}
	if _, err := sharingAction("start", "192.168.4.6/24", 7891, []string{"192.168.4.7/24"}); err == nil {
		t.Fatal("unlisted link accepted")
	}
	if _, err := AndroidSharing("start", "192.168.4.6/24", 7891, "[]"); err == nil {
		t.Fatal("started while offline")
	}
}

func TestCompactRulesetTemplates(t *testing.T) {
	source := strings.Replace(sample, "MATCH,自动选择", "ruleset=自动选择,https://test.invalid/groups.list,3600\n  - ruleset=DIRECT,[]FINAL", 1)
	edits := networkOptions{Overrides: profileOverrides{overrideFields: overrideFields{PrependRules: "ruleset=REJECT,[]DOMAIN,blocked.test"}, BypassLAN: true}}
	raw, err := effectiveRaw(source, edits)
	if err != nil || len(raw.RuleProvider) != 1 || raw.Rule[0] != "DOMAIN,blocked.test,REJECT" || raw.Rule[len(raw.Rule)-1] != "MATCH,DIRECT" {
		t.Fatal(err)
	}
	for _, p := range raw.RuleProvider {
		if p["interval"] != 3600 || p["format"] != "text" {
			t.Fatal("compact defaults")
		}
	}
	if _, err := Validate(source, t.TempDir()); err != nil {
		t.Fatal(err)
	}
}
