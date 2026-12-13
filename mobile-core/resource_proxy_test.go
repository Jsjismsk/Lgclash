package mobilecore

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/metacubex/mihomo/adapter/outboundgroup"
	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/tunnel"
)

// Parsing is enough to exercise the real selector and provider adapters.
// Don't start provider updaters or connect to external health-check URLs.
func useResourceProfile(t *testing.T, yaml string) {
	t.Helper()
	mu.Lock()
	t.Cleanup(mu.Unlock)
	if active != nil {
		t.Fatal("expected an idle core")
	}
	cfg, err := parseProfile(yaml, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	mode := tunnel.Mode()
	tunnel.SetMode(tunnel.Rule)
	active = cfg
	t.Cleanup(func() {
		active = nil
		tunnel.SetMode(mode)
		release(cfg)
	})
}

func TestResourceProxyRequiresSelectedNode(t *testing.T) {
	if p, err := resourceProxy("files.invalid"); p != nil || err != errStopped {
		t.Fatal("downloads require an active core")
	}
	useResourceProfile(t, `
proxies:
  - {name: Local, type: socks5, server: 127.0.0.1, port: 1080}
  - {name: Fast, type: direct}
proxy-groups:
  - {name: GLOBAL, type: select, proxies: [Main, Local]}
  - {name: Main, type: select, proxies: [DIRECT, Fast, COMPATIBLE, REJECT, REJECT-DROP, PASS, Backup, Auto, Pool]}
  - {name: Backup, type: fallback, proxies: [Fast, Local]}
  - {name: Auto, type: url-test, proxies: [Local]}
  - {name: Pool, type: load-balance, proxies: [Local]}
rules:
  - MATCH,Local
`)
	selectNode := active.Proxies["Main"].Adapter().(*outboundgroup.Selector)
	for _, name := range []string{"DIRECT", "Fast", "COMPATIBLE", "REJECT", "REJECT-DROP", "PASS", "Backup", "Auto", "Pool"} {
		if err := selectNode.Set(name); err != nil {
			t.Fatal(err)
		}
		proxy, err := resourceProxy("files.invalid")
		if name == "Auto" || name == "Pool" {
			if err != nil || proxy != active.Proxies["Local"] {
				t.Fatalf("%s: failed to pin the nested proxy: %v", name, err)
			}
		} else if proxy != nil || err != errResourceProxy {
			t.Fatalf("%s: selected an alternative or non-proxy route", name)
		}
	}
	tunnel.SetMode(tunnel.Direct)
	if p, err := resourceProxy("files.invalid"); p != nil || err != errResourceProxy {
		t.Fatal("direct mode must fail closed even with a valid proxy selected")
	}
}

func TestResourceProxyInlineProvider(t *testing.T) {
	useResourceProfile(t, `
proxy-providers:
  pool:
    type: inline
    payload:
      - {name: FromProvider, type: socks5, server: 127.0.0.1, port: 1080}
`)
	node, err := resourceProxy("files.invalid")
	if err != nil || node.Name() != "FromProvider" || node.Type() != C.Socks5 {
		t.Fatalf("did not resolve the provider-only GLOBAL selector: %v", err)
	}
}

func TestResourceProxyPinsImplicitGlobal(t *testing.T) {
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodConnect || r.Host != "files.invalid:443" {
			t.Errorf("unexpected proxy request: %s %s", r.Method, r.Host)
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer proxy.Close()
	useResourceProfile(t, fmt.Sprintf(`
proxies:
  - {name: Local, type: http, server: 127.0.0.1, port: %d}
proxy-groups:
  - {name: Main, type: select, proxies: [Backup, DIRECT]}
  - {name: Backup, type: fallback, proxies: [Local, DIRECT]}
rules:
  - MATCH,DIRECT
`, proxy.Listener.Addr().(*net.TCPAddr).Port))
	node, err := resourceProxy("files.invalid")
	if err != nil || node != active.Proxies["Local"] {
		t.Fatalf("rule mode ignored the selected provider: %v", err)
	}
	tunnel.SetMode(tunnel.Global)
	if p, err := resourceProxy("files.invalid"); err != nil || p != node {
		t.Fatal("global mode changed the selected node")
	}
	// A later selection must not affect the ongoing download.
	if err = active.Proxies["Main"].Adapter().(*outboundgroup.Selector).Set("DIRECT"); err != nil {
		t.Fatal(err)
	}
	if p, err := resourceProxy("files.invalid"); p != nil || err != errResourceProxy {
		t.Fatal("new download must reject the direct route")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Second)
	defer cancel()
	conn, err := node.DialContext(ctx, &C.Metadata{Type: C.INNER, NetWork: C.TCP, Host: "files.invalid", DstPort: 443})
	if err != nil {
		t.Fatal(err)
	}
	_ = conn.Close()
}
