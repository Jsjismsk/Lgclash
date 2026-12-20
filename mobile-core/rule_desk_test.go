package mobilecore

import (
	"encoding/json"
	"fmt"
	"net/netip"
	"strings"
	"testing"
)

func TestRuleTestTarget(t *testing.T) {
	for _, test := range []struct {
		input, want string
		port        uint16
	}{
		{"DOMAIN.invalid.", "domain.invalid", 443}, {"http://www.example.org/path?q=hidden", "www.example.org", 80},
		{"https://BÜCHER.test:8453/", "xn--bcher-kva.test", 8453},
		{"[2001:db8::123]:99", "2001:db8::123", 99}, {"198.51.100.8:8800", "198.51.100.8", 8800},
		{"service.test:3040", "service.test", 3040},
	} {
		m, err := testMetadata(inspection{Host: test.input, Network: "udp"})
		if err != nil || m.String() != test.want || m.DstPort != test.port {
			t.Fatalf("%q %v %v", test.input, m, err)
		}
	}
	for _, input := range []string{"", "https://", "https://name:pass@x.test", "/path", "127.0.0.1:0", "a:99999", "a:443https", "a b", "bad..host", "ftp://test", "[fe80::1%test]"} {
		if _, err := testMetadata(inspection{Host: input}); err == nil {
			t.Errorf("accepted %q", input)
		}
	}
	m, err := testMetadata(inspection{Host: "example.org", IP: "2001:db8::1", Process: "/bin/Example"})
	if err != nil || m.DstIP != netip.MustParseAddr("2001:db8::1") || m.Process != "Example" {
		t.Fatal("additional metadata missing")
	}
}

func TestOfflineRulesNoFetch(t *testing.T) {
	raw := strings.Replace(sample, "  - MATCH,自动选择", "  - RULESET,meta,REJECT\n  - MATCH,自动选择", 1) +
		"rule-providers: {meta: {type: http, url: 'https://not-called.invalid/file?private=1', behavior: domain, header: {Authorization: [private]}}}"
	msg, err := OfflineRules(raw, `{"overrides":{"enabled":true,"prependRules":"DOMAIN,high.test,REJECT"}}`, `{"operation":"page","provider":"meta"}`)
	var page rulePage
	if err != nil || json.Unmarshal([]byte(msg), &page) != nil || page.Total != 3 || len(page.Items) != 1 || page.Items[0].Index != 2 || page.Live || !page.Sources[0].Remote || page.Sources[0].References != 1 || strings.Contains(msg, "private") {
		t.Fatalf("wrong offline result: %v %s", err, msg)
	}
	if _, err = OfflineRules(raw, "{}", `{"operation":"refresh","provider":"meta"}`); err == nil {
		t.Fatal("offline refresh permitted")
	}
}

func TestRulePages(t *testing.T) {
	get := func(i int) ruleLine {
		return ruleLine{Index: i + 1, Type: "DomainSuffix", Payload: fmt.Sprintf("name%d.test", i), Hits: uint64(i % 3), Last: int64(i)}
	}
	p := pageOf(inspection{Offset: 64, Order: "hits"}, 225, get, nil, true)
	if p.Total != 225 || p.Hits != 225 || p.Used != 150 || len(p.Items) != 64 || p.Items[0].Index != 195 || p.Items[11].Index != 2 {
		t.Fatal("stable full-list sort failed")
	}
	p = pageOf(inspection{Order: "recent", Filter: "unused"}, 225, get, nil, true)
	if p.Matched != 75 || p.Items[0].Index != 223 {
		t.Fatal("filter failed")
	}
	p = pageOf(inspection{Search: "#132"}, 225, get, nil, true)
	if p.Matched != 1 || p.Items[0].Index != 132 {
		t.Fatal("exact jump failed")
	}
}
