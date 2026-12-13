package mobilecore

import (
	"bytes"
	"context"
	"crypto/x509"
	"encoding/base64"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"sync/atomic"
	"testing"
)

func TestConcordResourceTLSAndRedirectUseAuthenticatedConnect(t *testing.T) {
	const password = "24ac3c9ce903a511fbfb9eb641cad90c"
	backend := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if req.Header.Get("Proxy-Authorization") != "" {
			t.Error("credentials escaped the CONNECT handshake")
		}
		if req.URL.Path == "/redirect" {
			http.Redirect(w, req, "https://127.0.0.1:1/resource", http.StatusFound)
			return
		}
		_, _ = io.WriteString(w, "routed")
	}))
	defer backend.Close()
	const local = "127.0.0.1:1"
	var calls atomic.Int32
	wantAuth := "Basic " + base64.StdEncoding.EncodeToString([]byte(resourceUsername+":"+password))
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if req.Method != http.MethodConnect || req.Header.Get("Proxy-Authorization") != wantAuth ||
			(req.Host != backend.Listener.Addr().String() && req.Host != local) {
			t.Errorf("unexpected proxy request: %s %s", req.Method, req.Host)
			w.WriteHeader(http.StatusForbidden)
			return
		}
		calls.Add(1)
		target, err := net.Dial("tcp", backend.Listener.Addr().String())
		if err != nil {
			t.Error(err)
			return
		}
		defer target.Close()
		client, stream, err := w.(http.Hijacker).Hijack()
		if err != nil {
			t.Error(err)
			return
		}
		defer client.Close()
		_, _ = stream.WriteString("HTTP/1.1 200 Connection Established\r\n\r\n")
		_ = stream.Flush()
		go func() {
			_, _ = io.Copy(target, stream)
			_ = target.(*net.TCPConn).CloseWrite()
		}()
		_, _ = io.Copy(client, target)
	}))
	defer proxy.Close()
	t.Setenv("NO_PROXY", "127.0.0.1")
	client := concordResourceHTTPClient(proxy.Listener.Addr().(*net.TCPAddr).Port, password)
	defer client.CloseIdleConnections()
	transport := client.Transport.(*http.Transport)
	transport.TLSClientConfig.RootCAs = x509.NewCertPool()
	transport.TLSClientConfig.RootCAs.AddCert(backend.Certificate())
	u, err := url.Parse(backend.URL + "/redirect")
	if err != nil {
		t.Fatal(err)
	}
	var dst bytes.Buffer
	if err := fetchResource(context.Background(), client, u, &dst, 1024); err != nil {
		t.Fatal(err)
	}
	if dst.String() != "routed" || calls.Load() != 2 {
		t.Fatalf("expected two proxied CONNECTs, got %d (%s)", calls.Load(), &dst)
	}
	if conn, err := transport.DialContext(context.Background(), "tcp", backend.Listener.Addr().String()); conn != nil || err == nil {
		t.Fatalf("restricted transport can dial origins: %v %v", conn, err)
	}
}
