package mobilecore

import (
	"encoding/pem"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"github.com/metacubex/mihomo/component/ca"
	"github.com/metacubex/mihomo/hub/executor"
)

func TestBootstrapOnlySelfReferencingProviders(t *testing.T) {
	const base = "proxy-providers:\n  remote: {type: http, url: https://example.invalid/nodes%s}\n"
	const selector = "proxy-groups: [{name: Main, type: select, use: [remote]}]\n"
	const match = "rules: [\"MATCH,Main\"]\n"
	for _, tc := range []struct{ name, flag, rest, want string }{
		{"synthesized global", "", "", "DIRECT"},
		{"implicit global", "", selector, "DIRECT"},
		{"direct use", "", selector + match, "DIRECT"},
		{"empty list", "", "proxy-groups: [{name: Main, type: select, proxies: [], use: [remote]}]\n" + match, "DIRECT"},
		{"include all providers", "", "proxy-groups: [{name: Main, type: select, include-all-providers: true}]\n" + match, "DIRECT"},
		{"explicit route", ", proxy: Existing", selector + match, "Existing"},
		{"explicit reject", ", proxy: REJECT", selector + match, "REJECT"},
		{"other rule", "", selector + "rules: [\"DOMAIN,example.invalid,REJECT\",\"MATCH,Main\"]", ""},
		{"reject catch-all", "", selector + "rules: [\"MATCH,REJECT\"]", ""},
		{"static node", "", "proxies: [{name: Node, type: direct}]\n" + selector + match, ""},
		{"static policy", "", "proxy-groups: [{name: Main, type: select, proxies: [REJECT], use: [remote]}]\n" + match, ""},
		{"unrelated provider", "", "  second: {type: http, url: https://example.invalid/b}\nproxy-groups: [{name: Main, type: select, use: [second]}]\n" + match, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			raw, err := sanitized(fmt.Sprintf(base, tc.flag) + tc.rest)
			if err != nil {
				t.Fatal(err)
			}
			got, _ := raw.ProxyProvider["remote"]["proxy"].(string)
			if got != tc.want {
				t.Fatalf("download route %q, want %q", got, tc.want)
			}
		})
	}
}

func TestProviderBootstrapTLS(t *testing.T) {
	var calls atomic.Int32
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.UserAgent() != subscriptionUserAgent {
			t.Error("unexpected provider UA", r.UserAgent())
		}
		io.WriteString(w, "proxies: [{name: Supplied, type: socks5, server: 127.0.0.1, port: 18080}]\n")
	}))
	defer server.Close()
	document := fmt.Sprintf(`proxy-providers:
  remote: {type: http, url: %s/nodes}
proxy-groups:
  - {name: Main, type: select, empty-fallback: REJECT, use: [remote]}
rules: ["MATCH,Main"]`, server.URL)
	cfg, err := parseProfile(document, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	// Trust only the test endpoint in this process. Android profile data
	// cannot control CA roots, and no system certificate is changed.
	cfg.TLS.CustomTrustCert = []string{string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: server.Certificate().Raw}))}
	defer ca.ResetCertificate()
	active = cfg
	defer Stop()
	executor.ApplyConfig(cfg.Config, true)
	if calls.Load() != 1 || cfg.Providers["remote"].Count() != 1 || cfg.Providers["remote"].Proxies()[0].Name() != "Supplied" {
		t.Fatalf("provider failed to load from its empty selector, calls=%d", calls.Load())
	}
}
