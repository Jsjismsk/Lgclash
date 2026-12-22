//go:build mihomo_overlay && with_gvisor && (darwin || linux)

package mobilecore

import (
	"strconv"
	"strings"
	"testing"

	"go.yaml.in/yaml/v3"
)

func TestSessionDocumentTracksAppliedRulesModeAndLifecycle(t *testing.T) {
	Stop()
	if _, err := RuntimeProfile(); err != errStopped {
		t.Fatal("offline viewer must not read a previous session")
	}
	addr := reserveTestProxy(t, false)
	network.Overrides.Enabled = true
	network.Overrides.PrependRules = "DOMAIN,intranet.example,DIRECT"
	network.Overrides.IPv6 = "off"
	profile := "external-controller: 0.0.0.0:9999\nsecret: omit-from-viewer\nallow-lan: true\nipv6: true\ndns: {enable: true, ipv6: true, enhanced-mode: fake-ip, nameserver: [1.1.1.1]}\n" + sample
	if err := Start(profile, t.TempDir(), int64(vpnPair(t)[0]), guardFunc(func(fd int64) bool { return true }), "global"); err != nil {
		t.Fatal(err)
	}
	text, err := RuntimeProfile()
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(text, "omit-from-viewer") || strings.Contains(text, "external-controller") || !strings.Contains(text, "port: "+strconv.Itoa(addr.Port)) {
		t.Fatal("host policy not applied")
	}
	var parsed struct {
		Mode  string
		Rules []string
		IPv6  bool
		DNS   struct{ Enable, IPv6 bool }
		Tun   struct{ Enable bool }
	}
	if yaml.Unmarshal([]byte(text), &parsed) != nil || parsed.Mode != "global" || len(parsed.Rules) != 2 || parsed.Rules[0] != "DOMAIN,intranet.example,DIRECT" || parsed.IPv6 || !parsed.DNS.Enable || parsed.DNS.IPv6 || parsed.Tun.Enable {
		t.Fatalf("bad session data: %+v", parsed)
	}
	if err := SetMode("direct"); err != nil {
		t.Fatal(err)
	}
	if doc, err := RuntimeProfile(); err != nil || !strings.HasPrefix(doc, "mode: direct\n") {
		t.Fatal("mode stale")
	}
	Stop()
	if doc, err := RuntimeProfile(); err != errStopped || doc != "" {
		t.Fatal("stale data after disconnect")
	}
}
