//go:build with_gvisor && (darwin || linux)

package mobilecore

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/metacubex/mihomo/adapter"
	"github.com/metacubex/mihomo/adapter/outbound"
	"github.com/metacubex/mihomo/common/utils"
	C "github.com/metacubex/mihomo/constant"
)

// Redirect the fixed HTTPS target only in this fixture. Exercise the native
// URLTest transport, second request and HTTP status handling on loopback.
type loopbackProxy struct {
	C.Proxy
	url string
	t   *testing.T
}

func (p loopbackProxy) URLTest(ctx context.Context, url string, status utils.IntRanges[uint16]) (uint16, error) {
	if deadline, ok := ctx.Deadline(); !ok || time.Until(deadline) > delayTimeout || url != C.DefaultTestURL {
		p.t.Error("unexpected delay URL or deadline")
	}
	return p.Proxy.URLTest(ctx, p.url, status)
}

func (p loopbackProxy) AliveForTestUrl(string) bool {
	return p.Proxy.AliveForTestUrl(p.url)
}

func TestUnifiedDelay(t *testing.T) {
	raw, err := sanitized(sample + "unified-delay: false\n")
	if err != nil || !raw.UnifiedDelay {
		t.Fatalf("profile disabled unified delay: %v", err)
	}
	adapter.UnifiedDelay.Store(raw.UnifiedDelay)
	var requests atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodHead {
			t.Error("expected a HEAD request")
		}
		requests.Add(1)
		if r.URL.Path == "/redirect" {
			w.WriteHeader(http.StatusFound)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	defer server.Close()
	p := loopbackProxy{adapter.NewProxy(outbound.NewDirect()), server.URL, t}
	defer p.Close()
	if ms := measureDelay(t.Context(), p); ms < 1 || requests.Load() != 2 {
		t.Fatalf("delay=%d requests=%d", ms, requests.Load())
	}
	p.url += "/redirect"
	if ms := measureDelay(t.Context(), p); ms != -1 {
		t.Fatalf("redirect counted as success: %d", ms)
	}
}

func progressFor(t *testing.T, id string) delayProgress {
	t.Helper()
	var status delayProgress
	if err := json.Unmarshal([]byte(DelayResults(id)), &status); err != nil || status.Results == nil {
		t.Fatalf("invalid progress: %+v, err=%v", status, err)
	}
	return status
}

func TestDelayLifecycle(t *testing.T) {
	// Refuse the first CONNECT locally and stall all others until cancelled.
	started := make(chan struct{}, 32)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodConnect || r.Host != "www.gstatic.com:443" {
			t.Errorf("unexpected destination %s %s", r.Method, r.Host)
		}
		if r.Header.Get("X-Fast") != "" {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		started <- struct{}{}
		<-r.Context().Done()
	}))
	defer server.Close()
	_, port, _ := net.SplitHostPort(server.Listener.Addr().String())
	profile := fmt.Sprintf(`unified-delay: false
proxies:
  - {name: Fast, type: http, server: 127.0.0.1, port: %s, headers: {X-Fast: "yes"}}
`, port)
	names := []string{"Nested", "COMPATIBLE", "REJECT", "REJECT-DROP", "PASS", "PASS-RULE"}
	for i := range delayWorkers + 2 {
		profile += fmt.Sprintf("  - {name: N%d, type: http, server: 127.0.0.1, port: %s}\n", i, port)
		names = append(names, fmt.Sprintf("N%d", i))
	}
	profile += fmt.Sprintf(`proxy-groups:
  - {name: Main, type: select, proxies: [%s]}
  - {name: Nested, type: select, proxies: [REJECT, Fast]}
`, strings.Join(names, ", "))
	home := t.TempDir()
	defer Stop()
	adapter.UnifiedDelay.Store(false)
	id, err := StartDelayTest(profile, home, "Main", "", `{"Nested":"Fast"}`)
	if err != nil || !adapter.UnifiedDelay.Load() {
		t.Fatalf("offline unified delay failed: %v", err)
	}
	waitStarted := func() {
		t.Helper()
		select {
		case <-started:
		case <-time.After(2 * time.Second):
			t.Fatal("local requests did not start")
		}
	}
	for range delayWorkers {
		waitStarted()
	}
	select {
	case <-started:
		t.Fatal("concurrency limit exceeded")
	case <-time.After(25 * time.Millisecond):
	}
	p := progressFor(t, id)
	if p.Done || p.Total != delayWorkers+3 || p.Completed != 1 || len(p.Results) != 1 ||
		p.Results[0] != (delayResult{"Nested", -1}) || Groups() != "[]" {
		t.Fatalf("invalid offline result: %+v", p)
	}
	if p := progressFor(t, id); p.Completed != 1 || len(p.Results) != 0 {
		t.Fatalf("duplicate results: %+v", p)
	}
	next, err := StartDelayTest(profile, home, "Main", "N0", "")
	if err != nil {
		t.Fatal(err)
	}
	waitStarted()
	CancelDelayTest(id)
	if p := progressFor(t, next); p.Total != 1 || p.Done || !progressFor(t, id).Done {
		t.Fatalf("stale job interfered: %+v", p)
	}
	if _, err := Validate(sample, home); err != nil || !progressFor(t, next).Done {
		t.Fatalf("validation did not retire the old profile: %v", err)
	}

	if err := Start(profile, home, int64(vpnPair(t)[0]), guardFunc(func(int64) bool { return true }), "rule"); err != nil {
		t.Fatal(err)
	}
	before := Groups()
	live, err := StartDelayTest("", "", "Main", "N1", `{"Main":"N1"}`)
	if err != nil {
		t.Fatal(err)
	}
	waitStarted()
	if Groups() != before || progressFor(t, live).Done {
		t.Fatal("testing changed the running selector or blocked status reads")
	}
	for _, subset := range []string{"[]", "null", "not-json", `["REJECT","NotInGroup"]`} {
		if _, err := StartFilteredDelayTest("", "", "Main", "", "", subset); err == nil {
			t.Fatalf("expected invalid subset %q to fail closed", subset)
		}
	}
	retry, err := StartFilteredDelayTest("", "", "Main", "", "", `["N1","N1","N3","NotInGroup","REJECT"]`)
	if err != nil {
		t.Fatal(err)
	}
	waitStarted()
	waitStarted()
	if p := progressFor(t, retry); p.Total != 2 || p.Done || Groups() != before {
		t.Fatalf("retry must only test the two requested eligible members: %+v", p)
	}
	Stop()
	if p := progressFor(t, live); !p.Done || p.Total != 0 {
		t.Fatalf("job outlived VPN: %+v", p)
	}
}
