package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"

	C "github.com/metacubex/mihomo/constant"
	"go.yaml.in/yaml/v3"
)

func TestGeneratedSelectorPolicy(t *testing.T) {
	root := mihomoFixture(t)
	var routes profileRoutes
	if err := root.Decode(&routes); err != nil {
		t.Fatal(err)
	}
	// Three unavailable outbounds precede the only functioning SOCKS relay.
	nodes := []map[string]any{}
	for _, name := range []string{"PROXY", "bad2", "bad3"} {
		nodes = append(nodes, map[string]any{"name": name, "type": "socks5", "server": "127.0.0.1", "port": 1})
	}
	nodes = append(nodes, routes.Proxies[1])
	root = &yaml.Node{Kind: yaml.MappingNode, Tag: "!!map"}
	setField(root, "proxies", nodes)
	addDefaultRouting(root)
	plan := planRoutes(root, "")
	if plan.autoGroup != "PROXY 2" || len(plan.candidates) != 4 {
		t.Fatalf("generated plan: %+v", plan)
	}
	prepared, err := prepareProfile(root, 0, "rule")
	if err != nil {
		t.Fatal(err)
	}
	cfg, err := parseRuntime(prepared)
	if err != nil {
		t.Fatal(err)
	}
	set := watchSelectors(cfg.Proxies)
	if !selectReachable(t.Context(), plan, cfg.Proxies, "http://127.0.0.1/generate_204") {
		t.Fatal("did not reach second batch")
	}
	if current := cfg.Proxies["PROXY 2"].Unwrap(nil, false).Name(); current != "B" {
		t.Fatal(current)
	}
	set.activate(plan.autoGroup, "removed")
	automatic := set.groups[plan.autoGroup]
	if automatic.window == nil || automatic.opted {
		t.Fatal("stale opt-in did not restore generated group policy")
	}
	if automatic.Set("bad2") != nil || automatic.window != nil {
		t.Fatal("manual choice did not disable automatic recovery")
	}

	file := filepath.Join(t.TempDir(), "selection.json")
	if err := os.WriteFile(file, []byte(`{"PROXY 2":"bad2"}`), 0600); err != nil {
		t.Fatal(err)
	}
	if saved := planRoutes(root, file); saved.autoGroup != "" || saved.picks["PROXY 2"] != "bad2" {
		t.Fatalf("lost user choice: %+v", saved)
	}
	setField(root, "rules", []string{"DOMAIN-SUFFIX,example.invalid,PROXY 2", "MATCH,PROXY 2"})
	if planRoutes(root, "").autoGroup != "" {
		t.Fatal("explicit routing was treated as generated")
	}
}

func TestFailureWindow(t *testing.T) {
	now := time.Now()
	a := netip.MustParseAddrPort("127.0.0.1:1001")
	b := netip.MustParseAddrPort("127.0.0.1:1002")
	var f dialFailures
	timeout := fmt.Errorf("wrapped: %w", context.DeadlineExceeded)
	for range 10 {
		f.record(a, timeout, now)
	}
	for _, err := range []error{context.Canceled, errors.New("denied"), io.EOF} {
		f.record(b, err, now)
	}
	if f.armed {
		t.Fatal("single stream or unrelated error triggered failover")
	}
	now = now.Add(time.Minute)
	f.record(b, timeout, now)
	if f.armed {
		t.Fatal("expired failure was counted")
	}
	f.record(a, syscall.ECONNREFUSED, now)
	if !f.armed {
		t.Fatal("independent transport failures ignored")
	}
	f.record(b, nil, now)
	if f.armed {
		t.Fatal("recovery did not reset failure counter")
	}
}

const policyName = "🇸🇬 测试 / PROXY"

// Exercise a real Mihomo selector and HTTP CONNECT adapter. The origin port
// is never opened: only a response from the synthetic relay can succeed.
func TestSelectorFailover(t *testing.T) {
	stalled := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Accept the TCP dial but never acknowledge CONNECT.
		select {
		case <-r.Context().Done():
		case <-time.After(2 * time.Second):
		}
	}))
	defer stalled.Close()
	started := make(chan struct{})
	release := make(chan struct{})
	var once sync.Once
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		once.Do(func() {
			close(started)
			select {
			case <-release:
			case <-time.After(5 * time.Second):
			}
		})
		if r.Method != "CONNECT" {
			t.Errorf("unexpected request %s", r.Method)
		}
		c, _, err := w.(http.Hijacker).Hijack()
		if err != nil {
			t.Error(err)
			return
		}
		defer c.Close()
		_, _ = io.WriteString(c, "HTTP/1.1 200 Connection established\r\n\r\n")
	}))
	defer server.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	if err := initializeHome(t.TempDir(), ""); err != nil {
		t.Fatal(err)
	}
	config := fmt.Sprintf(`proxies:
  - {name: A, type: http, server: 127.0.0.1, port: %d}
  - {name: B, type: http, server: 127.0.0.1, port: %d}
proxy-groups:
  - {name: Nested, type: select, proxies: [DIRECT]}
  - {name: "%s", type: select, proxies: [DIRECT, REJECT, Nested, A, B]}
rules:
  - DOMAIN-SUFFIX,example.invalid,%s
  - MATCH,DIRECT
`, stalled.Listener.Addr().(*net.TCPAddr).Port, server.Listener.Addr().(*net.TCPAddr).Port, policyName, policyName)
	cfg, err := parseRuntime([]byte(config))
	if err != nil {
		t.Fatal(err)
	}
	set := watchSelectors(cfg.Proxies)
	g := set.groups[policyName]
	if g == nil || set.configure("missing") || !set.configure("") || !setSelection(cfg.Proxies[policyName], "A") {
		t.Fatal("selector not installed")
	}
	dial := func(ctx context.Context, port uint16) error {
		m := &C.Metadata{SrcIP: netip.MustParseAddr("127.0.0.1"), SrcPort: port, DstIP: netip.MustParseAddr("127.0.0.1"), DstPort: 1, Type: C.HTTP}
		conn, err := cfg.Proxies[policyName].DialContext(ctx, m)
		if conn != nil {
			conn.Close()
		}
		return err
	}
	failed := func(port uint16) {
		short, stop := context.WithTimeout(ctx, 40*time.Millisecond)
		defer stop()
		if err := dial(short, port); !transportFailure(err) || short.Err() != context.DeadlineExceeded {
			t.Fatalf("expected a relay timeout: %v", err)
		}
	}
	for port := uint16(1001); port <= 1004; port++ {
		failed(port)
	}
	if g.Now() != "A" {
		t.Fatal("manual pick lost without consent")
	}
	if !set.configure(policyName) {
		t.Fatal("could not opt in")
	}
	failed(0)
	failed(1005)
	failed(1005)
	failed(1006)
	result := make(chan error, 1)
	go func() { result <- dial(ctx, 1007) }()
	select {
	case <-started:
	case err := <-result:
		t.Fatalf("wrong trial: %v", err)
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	// Even a successful in-flight alternate cannot undo this manual choice.
	if !setSelection(cfg.Proxies[policyName], "A") {
		t.Fatal("manual choice failed")
	}
	close(release)
	if err := <-result; err != nil || g.Now() != "A" {
		t.Fatal("stale result overrode manual choice", err)
	}
	failed(1008)
	failed(1009)
	if err := dial(ctx, 1010); err != nil || g.Now() != "B" {
		t.Fatal("eligible alternate not selected", err)
	}
	snapshot, err := json.Marshal(cfg.Proxies[policyName])
	if err != nil || !strings.Contains(string(snapshot), `"now":"B"`) {
		t.Fatal("controller did not see changed proxy")
	}
	if !g.window.nextTry.After(time.Now().Add(20 * time.Second)) {
		t.Fatal("missing cooldown")
	}
	if !set.configure("") || !setSelection(cfg.Proxies[policyName], "A") {
		t.Fatal("could not return to profile policy")
	}
	for port := uint16(1011); port <= 1014; port++ {
		failed(port)
	}
	if g.Now() != "A" {
		t.Fatal("opt-out ignored")
	}
}
