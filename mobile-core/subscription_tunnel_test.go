//go:build with_gvisor && (darwin || linux)

package mobilecore

import (
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

// Terminate both the proxy hop and the signed HTTPS export in-process. The
// reserved host cannot be reached directly and no real network is used.
func TestSubscriptionThroughActiveMihomo(t *testing.T) {
	const target = "subscription.invalid:443"
	var connected atomic.Bool
	export := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.UserAgent() != "mihomo/1.19.35" || r.URL.RawQuery != "key=test" {
			t.Error("changed agent or signed query")
		}
		io.WriteString(w, "socks5://127.0.0.1:1080#Imported")
	}))
	defer export.Close()
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodConnect || r.Host != target {
			t.Error("wrong CONNECT target")
			return
		}
		c, rw, err := w.(http.Hijacker).Hijack()
		if err != nil {
			t.Error(err)
			return
		}
		defer c.Close()
		c.SetDeadline(time.Now().Add(5 * time.Second))
		dest, err := net.DialTimeout("tcp", export.Listener.Addr().String(), time.Second)
		if err != nil {
			t.Error(err)
			return
		}
		defer dest.Close()
		connected.Store(true)
		io.WriteString(c, "HTTP/1.1 200 Connection Established\r\n\r\n")
		go io.Copy(dest, rw)
		io.Copy(c, dest)
	}))
	defer proxy.Close()
	profile := fmt.Sprintf("proxies: [{name: Relay, type: http, server: 127.0.0.1, port: %d}]\nrules: [\"MATCH,Relay\"]", proxy.Listener.Addr().(*net.TCPAddr).Port)
	var protected atomic.Bool
	guard := guardFunc(func(fd int64) bool { protected.Store(fd > 0); return true })
	if err := Start(profile, t.TempDir(), int64(vpnPair(t)[0]), guard, "rule"); err != nil {
		t.Fatal(err)
	}
	tr := subscriptionTransport()
	defer tr.CloseIdleConnections()
	tr.TLSClientConfig.RootCAs = export.Client().Transport.(*http.Transport).TLSClientConfig.RootCAs
	tr.TLSClientConfig.ServerName = "example.com" // httptest's certificate
	response, err := fetchSubscriptionBytes(t.Context(), tr, "https://subscription.invalid/export?key=test")
	if err != nil || !connected.Load() || !protected.Load() {
		t.Fatalf("Mihomo not used for subscription: %v", err)
	}
	if _, err := NormalizeSubscription(string(response.Data)); err != nil {
		t.Fatal(err)
	}
	tr.CloseIdleConnections()
	Stop()
	if _, err := fetchSubscriptionBytes(t.Context(), tr, "https://subscription.invalid/after-stop"); err == nil {
		t.Fatal("stale session sent a request")
	}
}
