package mobilecore

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/metacubex/mihomo/adapter/outbound"
	"github.com/metacubex/mihomo/component/geodata/router"
	C "github.com/metacubex/mihomo/constant"
	"google.golang.org/protobuf/proto"
)

// This test adapter is the only route to the in-process HTTPS fixture. Keep
// TLS hostname verification enabled, even for the second host after a redirect.
type geoTestNode struct {
	C.ProxyAdapter
	endpoint string
	mu       sync.Mutex
	targets  []string
}

func (node *geoTestNode) DialContext(ctx context.Context, meta *C.Metadata) (C.Conn, error) {
	node.mu.Lock()
	node.targets = append(node.targets, meta.RemoteAddress())
	addr := node.endpoint
	node.mu.Unlock()
	if addr == "" {
		return nil, errors.New("proxy offline")
	}
	conn, err := (&net.Dialer{}).DialContext(ctx, "tcp", addr)
	if err != nil {
		return nil, err
	}
	return outbound.NewConn(conn, node), nil
}

func geoTestClient(t *testing.T, handler http.HandlerFunc) (*http.Client, *geoTestNode) {
	t.Helper()
	fixture := httptest.NewTLSServer(handler)
	t.Cleanup(fixture.Close)
	node := &geoTestNode{ProxyAdapter: outbound.NewDirect(), endpoint: fixture.Listener.Addr().String()}
	client := resourceClient(node)
	transport := client.Transport.(*http.Transport)
	transport.TLSClientConfig.RootCAs = fixture.Client().Transport.(*http.Transport).TLSClientConfig.RootCAs
	t.Cleanup(client.CloseIdleConnections)
	return client, node
}

func TestResourceRedirectsAndChecksumsUseOneNode(t *testing.T) {
	site, err := proto.Marshal(&router.GeoSiteList{Entry: []*router.GeoSite{{
		CountryCode: "CN", Domain: []*router.Domain{{Type: router.Domain_Full, Value: "site.invalid"}},
	}}})
	if err != nil {
		t.Fatal(err)
	}
	data := map[string][]byte{
		"/geoip.dat":   {10, 12, 10, 2, 'C', 'N', 18, 6, 10, 4, 1, 2, 3, 4},
		"/geosite.dat": site,
	}
	var hits atomic.Int32
	var corrupt atomic.Bool
	client, node := geoTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		if r.Host == "example.com" {
			http.Redirect(w, r, "https://127.0.0.1"+r.URL.Path, http.StatusFound)
			return
		}
		if r.Host != "127.0.0.1" || r.Referer() != "" {
			t.Errorf("unexpected redirect or leaked referrer")
		}
		file, checksum := strings.CutSuffix(r.URL.Path, ".sha256sum")
		body := data[file]
		if body == nil {
			t.Errorf("unexpected path %s", file)
		}
		if checksum {
			if corrupt.Load() {
				body = []byte("invalid")
			}
			fmt.Fprintf(w, "%x  %s\n", sha256.Sum256(body), file)
		} else {
			_, _ = w.Write(body)
		}
	})
	ip, _ := url.Parse("https://example.com/geoip.dat")
	siteURL, _ := url.Parse("https://example.com/geosite.dat")
	urls := [2]*url.URL{ip, siteURL}
	if err = downloadPair(t.Context(), client, t.TempDir(), urls, true); err != nil {
		t.Fatal(err)
	}
	node.mu.Lock()
	got := strings.Join(node.targets, ",")
	node.mu.Unlock()
	if hits.Load() != 8 || got != "example.com:443,127.0.0.1:443" {
		t.Fatalf("unproxied request: %d hits, dials %s", hits.Load(), got)
	}
	corrupt.Store(true)
	if err = downloadPair(t.Context(), client, t.TempDir(), urls, true); err != errGeoChecksum {
		t.Fatalf("bad checksum accepted: %v", err)
	}
	if err = downloadPair(t.Context(), client, t.TempDir(), urls, false); err != nil {
		t.Fatalf("custom links should not require hash files: %v", err)
	}
}

func TestResourceDownloadRestrictions(t *testing.T) {
	var hits atomic.Int32
	client, node := geoTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		switch r.URL.Path {
		case "/loop":
			http.Redirect(w, r, "/loop", 302)
		case "/downgrade":
			http.Redirect(w, r, "http://example.com/file", 301)
		case "/credentials":
			http.Redirect(w, r, "https://user:password@example.com/file", 307)
		case "/empty":
		case "/large":
			w.(http.Flusher).Flush()
			fmt.Fprint(w, "too much")
		default:
			w.WriteHeader(404)
		}
	})
	for _, tc := range []struct{ path, want string }{
		{"http://example.com", "geo:url"}, {"https://example.com/loop", "geo:url"},
		{"https://example.com/credentials", "geo:url"}, {"https://example.com/downgrade", "geo:url"},
		{"https://example.com/large", "geo:size"}, {"https://example.com/empty", "geo:size"},
		{"https://example.com/missing?token=SECRET", "geo:http:404"}, {"https://wrong.invalid/", "geo:tls"},
	} {
		u, _ := url.Parse(tc.path)
		if err := fetchResource(t.Context(), client, u, io.Discard, 2); err == nil || err.Error() != tc.want {
			t.Fatalf("want %s, got %v", tc.want, err)
		}
	}
	// The destination would be directly reachable and trusted if a fallback
	// existed. A failed adapter dial must not reach the fixture at all.
	before := hits.Load()
	u, _ := url.Parse("https://" + node.endpoint + "/secret")
	node.mu.Lock()
	node.endpoint = ""
	node.mu.Unlock()
	if err := fetchResource(t.Context(), client, u, io.Discard, 2); err != errGeoDownload || hits.Load() != before {
		t.Fatalf("unexpected fallback: %v", err)
	}
}

func TestResourceDownloadWithoutVPN(t *testing.T) {
	if err := DownloadGeoData(t.TempDir(), "https://example.invalid/ip", "https://example.invalid/site", true); err == nil || err.Error() != "geo:stopped" {
		t.Fatalf("expected stopped: %v", err)
	}
}
