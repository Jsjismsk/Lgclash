package mobilecore

import (
	"encoding/json"
	"errors"
	"net"
	"os"
	"strings"
	"testing"

	"github.com/metacubex/mihomo/log"
)

const sample = `
proxies:
  - {name: Local, type: socks5, server: 127.0.0.1, port: 1080}
proxy-groups:
  - {name: 自动选择, type: select, proxies: [Local, DIRECT]}
rules:
  - MATCH,自动选择
`

func TestValidate(t *testing.T) {
	data, err := Validate(sample, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	var groups []group
	if err := json.Unmarshal([]byte(data), &groups); err != nil || len(groups) != 2 ||
		groups[0].Name != "自动选择" || groups[0].Selected != "Local" ||
		groups[1].Name != "GLOBAL" || groups[1].Selected != "自动选择" {
		t.Fatalf("unexpected selector groups: %s", data)
	}
	if Groups() != "[]" {
		t.Fatal("validation must not start a session")
	}
}

func TestLocalAddressRules(t *testing.T) {
	rules := []string{
		"GEOIP,private,DIRECT,no-resolve",
		"SRC-GEOIP, PRIVATE ,Local",
		"GEOIP,CN,Local",
		"DOMAIN,private,DIRECT",
	}
	useLocalAddressRules(rules)
	want := []string{
		"GEOIP,LAN,DIRECT,no-resolve",
		"SRC-GEOIP,LAN,Local",
		"GEOIP,CN,Local",
		"DOMAIN,private,DIRECT",
	}
	for i := range want {
		if rules[i] != want[i] {
			t.Errorf("got %q, want %q", rules[i], want[i])
		}
	}
}

func TestDefaultGlobalSelection(t *testing.T) {
	for name, profile := range map[string]string{
		"Main": strings.Replace(sample, "proxy-groups:\n", "proxy-groups:\n  - {name: Main, type: select, proxies: [自动选择]}\n", 1),
		"Local": `
proxy-providers:
  nodes:
    type: inline
    payload:
      - {name: Local, type: http, server: 127.0.0.1, port: 8080}
`,
	} {
		data, err := Validate(profile, t.TempDir())
		if err != nil {
			t.Fatal(err)
		}
		var groups []group
		if err := json.Unmarshal([]byte(data), &groups); err != nil || len(groups) == 0 {
			t.Fatalf("no groups: %s", data)
		}
		if global := groups[len(groups)-1]; global.Name != "GLOBAL" || global.Selected != name {
			t.Fatalf("unexpected initial selection: %s", data)
		}
	}
}

func TestRejectProfiles(t *testing.T) {
	for _, invalid := range []string{
		"mixed-port: 7890",
		"proxies: [secret",
		"proxies: [{type: invalid, name: secret}]",
		sample + "proxy-providers: {f: {type: file, path: ../secret}}",
		sample + "rule-providers: {f: {type: http, url: file:///secret}}",
		strings.Replace(sample, "MATCH,自动选择", "MATCH,secret", 1),
	} {
		if _, err := Validate(invalid, t.TempDir()); err == nil || strings.Contains(err.Error(), "secret") {
			t.Fatalf("expected redacted validation error, got %v", err)
		}
	}
}

func TestControlPlaneCannotBeOverridden(t *testing.T) {
	raw, err := sanitized(sample + `
port: 8080
mixed-port: 7890
allow-lan: true
external-controller: 0.0.0.0:9090
external-ui: ../../ui
log-level: debug
listeners: [{type: http, port: 8081}]
tun: {enable: true, file-descriptor: 8}
dns: {enable: false, listen: "0.0.0.0:53", ipv6: true}
proxy-providers:
  a: {type: http, url: "https://example.invalid/provider", path: ../outside}
`)
	if err != nil {
		t.Fatal(err)
	}
	if raw.AllowLan || raw.Port != 0 || raw.MixedPort != 0 || raw.ExternalController != "" ||
		raw.ExternalUI != "" || len(raw.Listeners) != 0 || raw.Tun.Enable || raw.LogLevel != log.SILENT ||
		!raw.DNS.Enable || raw.DNS.Listen != "" || raw.DNS.IPv6 || raw.IPv6 ||
		raw.ProxyProvider["a"]["path"] != nil {
		t.Fatal("untrusted configuration escaped the routing allowlist")
	}
}

type guardFunc func(fd int64) bool

func (f guardFunc) Protect(fd int64) bool { return f(fd) }

func TestProtectionFailure(t *testing.T) {
	c, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	raw, err := c.SyscallConn()
	if err != nil {
		t.Fatal(err)
	}
	var seen bool
	var p Protector = guardFunc(func(fd int64) bool { seen = fd > 0; return false })
	guard.Store(&p)
	defer guard.Store(nil)
	if protectSocket("udp", "", raw) == nil || !seen {
		t.Fatal("unprotected socket accepted")
	}
}

func TestStartRollback(t *testing.T) {
	home := t.TempDir()
	protector := guardFunc(func(int64) bool { return true })
	if err := Start(sample, home, 0, protector, "bad"); !errors.Is(err, errMode) {
		t.Fatal("invalid mode accepted")
	}
	if err := Start(sample, home, 1<<31-1, protector, "rule"); err == nil {
		t.Fatal("invalid descriptor accepted")
	}
	if guard.Load() != nil || active != nil || device != nil || Groups() != "[]" {
		t.Fatal("partial session survived failed startup")
	}
	Stop()
	if !errors.Is(SetMode("direct"), errStopped) || !errors.Is(SelectProxy("GLOBAL", "DIRECT"), errStopped) {
		t.Fatal("control while stopped")
	}
}

func TestPrivateHome(t *testing.T) {
	home := t.TempDir() + "/core"
	if _, err := Validate(sample, home); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(home)
	if err != nil || info.Mode().Perm() != 0700 {
		t.Fatalf("insecure profile directory: %v", err)
	}
}
