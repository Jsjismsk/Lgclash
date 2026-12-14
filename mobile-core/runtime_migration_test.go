//go:build mihomo_overlay && with_gvisor && (darwin || linux)

package mobilecore

import (
	"bufio"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	C "github.com/metacubex/mihomo/constant"
)

// Cover the first request after importing a link subscription, including
// the selected route. Both proxy hops terminate on this machine.
func TestAndroidBase64SubscriptionFirstRequest(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "CONNECT" || r.Host != "test.invalid:443" {
			t.Error("wrong relay target")
			return
		}
		conn, rw, err := w.(http.Hijacker).Hijack()
		if err != nil {
			t.Error(err)
			return
		}
		defer conn.Close()
		_ = conn.SetDeadline(time.Now().Add(4 * time.Second))
		_, _ = io.WriteString(conn, "HTTP/1.1 200 OK\r\n\r\n")
		if body, err := rw.ReadString('\n'); err != nil || body != "ping\n" {
			t.Error("proxy did not receive payload")
			return
		}
		_, _ = io.WriteString(conn, "pong\n")
	}))
	defer server.Close()
	body := "http://127.0.0.1:1#Wrong\n" + server.URL + "#Chosen\n"
	text, err := NormalizeSubscription(base64.RawURLEncoding.EncodeToString([]byte(body)))
	if err != nil {
		t.Fatal(err)
	}
	home := t.TempDir()
	if _, err := Validate(text, home); err != nil {
		t.Fatal(err)
	}
	addr := reserveTestProxy(t, false)
	if err := StartWithSelections(text, home, int64(vpnPair(t)[0]), guardFunc(func(int64) bool { return true }),
		"rule", `{"GLOBAL":"Chosen"}`); err != nil {
		t.Fatal(err)
	}
	client, err := net.DialTimeout("tcp4", addr.String(), time.Second)
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	_ = client.SetDeadline(time.Now().Add(5 * time.Second))
	_, _ = fmt.Fprint(client, "CONNECT test.invalid:443 HTTP/1.1\r\nHost: test.invalid:443\r\n\r\n")
	in := bufio.NewReader(client)
	res, err := http.ReadResponse(in, &http.Request{Method: http.MethodConnect})
	if err != nil || res.StatusCode != http.StatusOK {
		t.Fatalf("local listener failed CONNECT: %v", err)
	}
	_, _ = io.WriteString(client, "ping\n")
	if answer, err := in.ReadString('\n'); err != nil || answer != "pong\n" {
		t.Fatal("selected proxy did not relay response", err)
	}
}

func TestAndroidMihomoIdentity(t *testing.T) {
	if C.Version != "v1.19.35" || subscriptionUserAgent != "mihomo/"+strings.TrimPrefix(C.Version, "v") {
		t.Fatalf("unexpected build %q for %q", C.Version, subscriptionUserAgent)
	}
	cfg, err := sanitized(sample + "global-ua: old-custom-ua\n")
	if err != nil || cfg.GlobalUA != subscriptionUserAgent || cfg.GeoAutoUpdate || cfg.GeoXUrl.GeoSite != "" {
		t.Fatal("invalid embedded core defaults", err)
	}
}

func TestIncludeAllRestoresSelectionBeforeForwarding(t *testing.T) {
	const profile = `proxies:
  - {name: A, type: socks5, server: 127.0.0.1, port: 10001}
  - {name: B, type: socks5, server: 127.0.0.1, port: 10002}
proxy-groups:
  - {name: Route, type: select, include-all: true, proxies: [DIRECT]}
rules:
  - MATCH,Route
`
	for _, check := range []struct{ name, input, saved, expected string }{
		{"first connection", profile, "{}", "A"},
		{"explicit direct", profile, `{"Route":"DIRECT"}`, "DIRECT"},
		{"saved node", profile, `{"Route":"B"}`, "B"},
		{"removed node", profile, `{"Route":"removed"}`, "A"},
		{"declared default", strings.Replace(profile, "include-all: true", "include-all: true, default-selected: DIRECT", 1), "{}", "DIRECT"},
		{"explicit list", strings.Replace(profile, "include-all: true, proxies: [DIRECT]", "proxies: [DIRECT, A, B]", 1), "{}", "DIRECT"},
	} {
		t.Run(check.name, func(t *testing.T) {
			text, err := NormalizeSubscription(check.input)
			if err != nil {
				t.Fatal(err)
			}
			if err := StartWithSelections(text, t.TempDir(), int64(vpnPair(t)[0]), guardFunc(func(int64) bool { return true }), "rule", check.saved); err != nil {
				t.Fatal(err)
			}
			var groups []group
			if err := json.Unmarshal([]byte(Groups()), &groups); err != nil || len(groups) != 2 || groups[0].Selected != check.expected || len(groups[0].Options) != 3 || groups[1].Selected != "Route" {
				t.Fatalf("unexpected groups: %s", Groups())
			}
		})
	}
}
