//go:build mihomo_overlay && with_gvisor && (darwin || linux)

package mobilecore

import (
	"bufio"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	credentials "github.com/metacubex/mihomo/component/auth"
	store "github.com/metacubex/mihomo/listener/auth"
	"github.com/metacubex/mihomo/tunnel"
)

func TestLocalProxyChainRelay(t *testing.T) {
	var hits atomic.Int32
	exit := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "CONNECT" || r.Host != "target.invalid:80" || hits.Add(1) != 2 {
			t.Error("unexpected exit request", r.Method, r.Host)
			return
		}
		c, rw, err := w.(http.Hijacker).Hijack()
		if err != nil {
			t.Error(err)
			return
		}
		defer c.Close()
		_, _ = io.WriteString(c, "HTTP/1.1 200 Connection established\r\n\r\n")
		if _, err = http.ReadRequest(rw.Reader); err != nil {
			t.Error(err)
			return
		}
		_, _ = io.WriteString(c, "HTTP/1.1 200 OK\r\nContent-Length: 6\r\nConnection: close\r\n\r\npassed")
	}))
	defer exit.Close()
	entry := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "CONNECT" || r.Host != exit.Listener.Addr().String() || hits.Add(1) != 1 {
			t.Error("unexpected entry request", r.Host)
			return
		}
		upstream, err := net.DialTimeout("tcp", exit.Listener.Addr().String(), time.Second)
		if err != nil {
			t.Error(err)
			return
		}
		defer upstream.Close()
		c, rw, err := w.(http.Hijacker).Hijack()
		if err != nil {
			t.Error(err)
			return
		}
		defer c.Close()
		_, _ = io.WriteString(c, "HTTP/1.1 200 Connection established\r\n\r\n")
		go func() { _, _ = io.Copy(upstream, rw.Reader) }()
		_, _ = io.Copy(c, upstream)
	}))
	defer entry.Close()
	addr := reserveTestProxy(t, false)
	network.Overrides.Chain = []string{"Entry", "Exit"}
	profile := fmt.Sprintf(`proxies:
 - {name: Entry, type: http, server: 127.0.0.1, port: %d}
 - {name: Exit, type: http, server: 127.0.0.1, port: %d}
ruleset: {Test: ['DOMAIN,target.invalid']}
rules: ['RULESET,Test,Exit','MATCH,REJECT']
`, entry.Listener.Addr().(*net.TCPAddr).Port, exit.Listener.Addr().(*net.TCPAddr).Port)
	if err := Start(profile, t.TempDir(), int64(vpnPair(t)[0]), guardFunc(func(int64) bool { return true }), "rule"); err != nil {
		t.Fatal(err)
	}
	client := &http.Client{Transport: &http.Transport{Proxy: http.ProxyURL(&url.URL{Scheme: "http", Host: addr.String()}), DisableKeepAlives: true}, Timeout: 5 * time.Second}
	resp, err := client.Get("http://target.invalid/")
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(resp.Body)
	if err != nil || string(body) != "passed" || hits.Load() != 2 {
		t.Fatalf("unexpected chain result %v, %s, %d", err, string(body), hits.Load())
	}
}

func TestSharedHTTPAuthentication(t *testing.T) {
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	server := &systemProxyServer{Tunnel: tunnel.Tunnel, listener: ln, clients: map[net.Conn]struct{}{}, auth: store.NewAuthStore(credentials.NewAuthenticator([]credentials.AuthUser{{User: "demo", Pass: "example"}}))}
	go server.serve()
	defer server.close()
	for _, part := range []struct{ auth, status string }{{"", "407"}, {"Basic ZGVtbzpiYWQ=", "403"}, {"Basic ZGVtbzpleGFtcGxl", "200"}} {
		c, err := net.Dial("tcp", ln.Addr().String())
		if err != nil {
			t.Fatal(err)
		}
		_ = c.SetDeadline(time.Now().Add(3 * time.Second))
		fmt.Fprintf(c, "CONNECT localhost:1 HTTP/1.1\r\nHost: localhost:1\r\nProxy-Authorization: %s\r\n\r\n", part.auth)
		line, err := bufio.NewReader(c).ReadString('\n')
		_ = c.Close()
		if err != nil || !strings.Contains(line, " "+part.status+" ") {
			t.Fatalf("%v %s", err, line)
		}
	}
}
