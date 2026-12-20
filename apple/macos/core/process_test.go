package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

// Run the actual binary at the same process boundary used by the Swift app.
// A fake upstream can only answer with "relay"; bypassing it returns "direct".
func TestMihomoProcessForwarding(t *testing.T) {
	bin := os.Getenv("LGCLASH_TEST_CORE")
	if bin == "" {
		t.Skip("run apple/scripts/test-mac.sh to build the host binary")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	origin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { io.WriteString(w, "direct") }))
	defer origin.Close()
	relay := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "CONNECT" {
			t.Errorf("expected CONNECT, got %s", r.Method)
			return
		}
		c, rw, err := w.(http.Hijacker).Hijack()
		if err != nil {
			t.Error(err)
			return
		}
		defer c.Close()
		_ = c.SetDeadline(time.Now().Add(5 * time.Second))
		_, _ = io.WriteString(c, "HTTP/1.1 200 Connection established\r\n\r\n")
		if _, err = http.ReadRequest(rw.Reader); err != nil {
			t.Error(err)
			return
		}
		_, _ = io.WriteString(c, "HTTP/1.1 200 OK\r\nContent-Length: 5\r\nConnection: close\r\n\r\nrelay")
	}))
	defer relay.Close()
	links := "http://127.0.0.1:1#broken\n" + relay.URL + "#working\n"
	normalize := exec.CommandContext(ctx, bin, "--normalize-profile", "--subscription")
	normalize.Stdin = strings.NewReader(base64.RawURLEncoding.EncodeToString([]byte(links)))
	profile, err := normalize.Output()
	if err != nil {
		t.Fatal(err)
	}
	home := t.TempDir()
	selections := filepath.Join(home, "pick.json")
	if err = os.WriteFile(selections, []byte(`{"PROXY":"working"}`), 0600); err != nil {
		t.Fatal(err)
	}
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := strconv.Itoa(ln.Addr().(*net.TCPAddr).Port)
	ln.Close()
	secret := strings.Repeat("a", 40)
	command := func() *exec.Cmd {
		cmd := exec.CommandContext(ctx, bin, "-home", home, "-port", port)
		cmd.Env = append(os.Environ(), "LGCLASH_CONTROLLER_SECRET="+secret, "LGCLASH_SELECTION_FILE="+selections,
			"LGCLASH_FAILOVER_GROUP=removed-group")
		cmd.Stdin = bytes.NewReader(profile)
		return cmd
	}
	cmd := command()
	out, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err = cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = cmd.Process.Signal(os.Interrupt); _ = cmd.Wait() }()
	scan := bufio.NewScanner(out)
	var ready event
	for scan.Scan() {
		if json.Unmarshal(scan.Bytes(), &ready) != nil {
			t.Fatal("non-JSON control message")
		}
		if ready.Kind == "error" {
			t.Fatal(ready.Message)
		}
		if ready.Kind == "ready" {
			break
		}
	}
	if ready.Kind != "ready" || ready.TUN || ready.Version != "v1.19.35" {
		t.Fatalf("unexpected core handshake: %+v", ready)
	}
	switched := make(chan event, 1)
	go func() {
		for scan.Scan() {
			var notice event
			if json.Unmarshal(scan.Bytes(), &notice) == nil && notice.Kind == "failover" {
				switched <- notice
			}
		}
	}()
	control := "http://127.0.0.1:" + strconv.Itoa(ready.Port)
	api := func(method, path, body string, auth bool, want int) []byte {
		req, err := http.NewRequestWithContext(ctx, method, control+path, strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		if auth {
			req.Header.Set("Authorization", "Bearer "+secret)
		}
		client := &http.Client{Transport: &http.Transport{DisableKeepAlives: true}, Timeout: 3 * time.Second}
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if res.StatusCode != want {
			t.Fatalf("%s %s got %d", method, path, res.StatusCode)
		}
		result, err := io.ReadAll(res.Body)
		if err != nil {
			t.Fatal(err)
		}
		return result
	}
	check := func(want string) {
		for _, kind := range []string{"http", "socks5"} {
			endpoint := &url.URL{Scheme: kind, Host: net.JoinHostPort("127.0.0.1", port)}
			client := &http.Client{Transport: &http.Transport{Proxy: http.ProxyURL(endpoint), DisableKeepAlives: true}, Timeout: 4 * time.Second}
			res, err := client.Get(origin.URL)
			if err != nil {
				t.Fatal(err)
			}
			body, err := io.ReadAll(res.Body)
			res.Body.Close()
			if err != nil || string(body) != want {
				t.Fatalf("%s expected %s, got %q (%v)", kind, want, body, err)
			}
		}
	}
	api("GET", "/version", "", false, 401)
	api("GET", "/rules", "", true, 200)
	api("GET", "/connections", "", true, 200)
	api("POST", "/inspect-rules", `{"operation":"page"}`, false, 401)
	api("POST", "/inspect-rules", `{"operation":"trace","host":"bad address"}`, true, 400)
	view := func() []byte { return api("POST", "/inspect-rules", `{"operation":"page"}`, true, 200) }
	before := view()
	test := api("POST", "/inspect-rules", `{"operation":"trace","host":"https://test.invalid/?never=publish"}`, true, 200)
	if !bytes.Contains(test, []byte(`"path":["PROXY","working"]`)) || bytes.Contains(test, []byte("publish")) || !bytes.Equal(before, view()) {
		t.Fatalf("invalid decision or modified metadata: %s", test)
	}
	api("POST", "/traffic-window", `{"operation":"read"}`, false, 401)
	var win struct {
		Session string
		Samples []any
	}
	data := api("POST", "/traffic-window", `{"operation":"read"}`, true, 200)
	if json.Unmarshal(data, &win) != nil || win.Session == "" || len(win.Samples) == 0 {
		t.Fatal("missing baseline")
	}
	api("POST", "/traffic-window", `{"operation":"mark","session":"old"}`, true, 400)
	mark := api("POST", "/traffic-window", `{"operation":"mark","session":"`+win.Session+`"}`, true, 200)
	if !bytes.Contains(mark, []byte(`"mark":`)) {
		t.Fatal("missing mark")
	}
	api("POST", "/sharing", `{"operation":"status"}`, true, 200)
	api("POST", "/sharing", `{"operation":"start","address":"0.0.0.0/0","port":7891}`, true, 400)
	check("relay")
	if bytes.Equal(view(), before) {
		t.Fatal("real requests did not reach rule counters")
	}
	api("PUT", "/failover", `{"group":"PROXY"}`, false, 401)
	api("PUT", "/failover", `{"group":"removed-group"}`, true, 400)
	api("PUT", "/failover", `{"group":"PROXY"}`, true, 204)
	api("PUT", "/proxies/PROXY", `{"name":"broken"}`, true, 204)
	// Swift alone persists explicit selections. Runtime recovery must leave
	// that file unchanged, including after the live selector reports success.
	pinned := []byte(`{"PROXY":"broken"}`)
	if err := os.WriteFile(selections, pinned, 0600); err != nil {
		t.Fatal(err)
	}
	endpoint := &url.URL{Scheme: "http", Host: net.JoinHostPort("127.0.0.1", port)}
	client := &http.Client{Transport: &http.Transport{Proxy: http.ProxyURL(endpoint), DisableKeepAlives: true}, Timeout: 3 * time.Second}
	results := make(chan string, 3)
	for range 3 {
		go func() {
			resp, err := client.Get(origin.URL)
			if err != nil {
				results <- ""
				return
			}
			defer resp.Body.Close()
			body, _ := io.ReadAll(resp.Body)
			results <- string(body)
		}()
	}
	for range 3 {
		if body := <-results; body != "relay" {
			t.Fatalf("expected recovery via relay, got %q", body)
		}
	}
	select {
	case notice := <-switched:
		if !strings.Contains(notice.Message, "working") || notice.Level != "info" {
			t.Fatal(notice)
		}
	case <-time.After(time.Second):
		t.Fatal("no recovery event")
	}
	var live struct {
		Proxies map[string]struct{ Now string }
	}
	if json.Unmarshal(api("GET", "/proxies", "", true, 200), &live) != nil || live.Proxies["PROXY"].Now != "working" {
		t.Fatal("recovered selection missing from API")
	}
	if saved, err := os.ReadFile(selections); err != nil || !bytes.Equal(saved, pinned) {
		t.Fatal("recovery overwrote manual choice")
	}
	api("PUT", "/failover", `{"group":""}`, true, 204)
	api("PATCH", "/configs", `{"mode":"direct"}`, true, 204)
	check("direct")
	api("PATCH", "/configs", `{"mode":"global"}`, true, 204)
	check("relay")
	api("PUT", "/proxies/GLOBAL", `{"name":"DIRECT"}`, true, 204)
	check("direct")
	saved := filepath.Join(home, "config.yaml")
	prior, err := os.ReadFile(saved)
	if err != nil || bytes.Contains(prior, []byte(secret)) || !bytes.Contains(prior, []byte("mihomo/1.19.35")) {
		t.Fatal("unexpected persisted profile")
	}
	conflict := command()
	conflict.Stdin = strings.NewReader("rules: [\"MATCH,DIRECT\"]")
	output, err := conflict.Output()
	if err == nil || !bytes.Contains(output, []byte(`"kind":"error"`)) || bytes.Contains(output, []byte(`"kind":"ready"`)) {
		t.Fatal("occupied mixed port reported success")
	}
	if current, err := os.ReadFile(saved); err != nil || !bytes.Equal(prior, current) {
		t.Fatal("failed startup changed last working profile")
	}
	t.Logf("Mihomo %s HTTP, SOCKS, routing changes and port conflict passed", ready.Version)
}

// Import a remote-only profile with no initial outbounds, then let a real
// Mihomo process try to populate it. The default route points at this very
// provider, so the initial request needs a bootstrap path.
func TestProviderBootstrapAndFailure(t *testing.T) {
	bin := os.Getenv("LGCLASH_TEST_CORE")
	if bin == "" {
		t.Skip("run apple/scripts/test-mac.sh to build the host binary")
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.UserAgent() != "mihomo/1.19.35" {
			t.Errorf("provider UA = %q", r.UserAgent())
		}
		if r.URL.Path == "/ok" {
			io.WriteString(w, "proxies: [{name: relay, type: socks5, server: 127.0.0.1, port: 1}]")
			return
		}
		io.WriteString(w, "<html>expired</html>")
	}))
	defer server.Close()
	for _, test := range []struct{ path, kind string }{{"/ok", "ready"}, {"/expired", "error"}} {
		t.Run(test.kind, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
			defer cancel()
			home := t.TempDir()
			ln, err := net.Listen("tcp4", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			port := strconv.Itoa(ln.Addr().(*net.TCPAddr).Port)
			ln.Close()
			cmd := exec.CommandContext(ctx, bin, "-home", home, "-port", port)
			cmd.Env = append(os.Environ(), "LGCLASH_CONTROLLER_SECRET="+strings.Repeat("b", 40))
			cmd.Stdin = strings.NewReader("proxy-providers:\n  feed: {type: http, url: '" + server.URL + test.path + "'}\n")
			out, err := cmd.StdoutPipe()
			if err != nil {
				t.Fatal(err)
			}
			if err = cmd.Start(); err != nil {
				t.Fatal(err)
			}
			defer func() { _ = cmd.Process.Signal(os.Interrupt); _ = cmd.Wait() }()
			scan := bufio.NewScanner(out)
			var status event
			for scan.Scan() {
				if json.Unmarshal(scan.Bytes(), &status) != nil {
					t.Fatal("invalid event")
				}
				if status.Kind == "ready" || status.Kind == "error" {
					break
				}
			}
			if status.Kind != test.kind {
				t.Fatalf("wanted %s, got %s", test.kind, status.Kind)
			}
			_, err = os.Stat(filepath.Join(home, "config.yaml"))
			if (test.kind == "ready") != (err == nil) {
				t.Fatal("unexpected runtime profile commit")
			}
		})
	}
}
