package mobilecore

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestDownloadDirectSubscription(t *testing.T) {
	const quota = "upload=10; download=50; total=200"
	const body = "socks5://127.0.0.1:1080#Node"
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.UserAgent() != "mihomo/1.19.35" || r.Header.Get("Accept-Encoding") != "gzip, deflate" || r.Referer() != "" {
			t.Error("unexpected headers")
		}
		switch r.URL.Path {
		case "/import":
			if r.URL.RawQuery != "token=a%2Fb%2B%3D" {
				t.Error("signed query changed")
			}
			w.Header().Set("X-Amz-Meta-Subscription-Userinfo", quota)
			http.Redirect(w, r, "/export", http.StatusTemporaryRedirect)
		case "/export":
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			io.WriteString(w, body)
		case "/downgrade":
			http.Redirect(w, r, "http://denied.invalid", 302)
		case "/loop":
			http.Redirect(w, r, "/loop", 302)
		case "/partial":
			w.WriteHeader(http.StatusPartialContent)
			io.WriteString(w, body)
		case "/oversize":
			w.Header().Set("Content-Length", strconv.Itoa(maxSubscriptionBytes+1))
			w.WriteHeader(http.StatusOK)
		case "/chunked":
			w.(http.Flusher).Flush()
			io.WriteString(w, strings.Repeat("x", maxSubscriptionBytes+1))
		default:
			w.WriteHeader(401)
		}
	}))
	defer server.Close()
	tr := subscriptionTransport()
	defer tr.CloseIdleConnections()
	if tr.Proxy != nil || tr.DialContext != nil {
		t.Fatal("stopped transfer must be direct")
	}
	tr.TLSClientConfig.RootCAs = server.Client().Transport.(*http.Transport).TLSClientConfig.RootCAs
	response, err := fetchSubscriptionBytes(t.Context(), tr, server.URL+"/import?token=a%2Fb%2B%3D")
	if err != nil || response.UserInfo != quota || !strings.Contains(response.ContentType, "utf-8") || string(response.Data) != body {
		t.Fatal("lost data, charset or redirect quota", err)
	}
	for path, code := range map[string]string{"/downgrade": "redirect", "/loop": "redirect", "/partial": "http:206", "/invalid?token=sensitive": "http:401", "/oversize": "too-large", "/chunked": "too-large"} {
		response, err = fetchSubscriptionBytes(t.Context(), tr, server.URL+path)
		if response != nil || err == nil || err.Error() != "subscription:"+code {
			t.Errorf("expected subscription:%s, got %v", code, err)
		}
	}
	if _, err = DownloadSubscription(server.URL + "/import?token=sensitive"); err == nil || err.Error() != "subscription:tls" {
		t.Fatalf("untrusted certificate accepted or error leaked: %v", err)
	}
	for _, url := range []string{"http://fixture.invalid", "https://user:pwd@fixture.invalid", "https://fixture.invalid:65536", "https://fixture.invalid:0", "https://"} {
		if _, err = DownloadSubscription(url); !errors.Is(err, errSubscriptionFormat) {
			t.Fatalf("invalid URL accepted, err %v", err)
		}
	}
	if subscriptionTimeout != 20*time.Second {
		t.Fatal("subscription timeout changed")
	}
	ctx, cancel := context.WithTimeout(t.Context(), time.Nanosecond)
	defer cancel()
	<-ctx.Done()
	if _, err = fetchSubscriptionBytes(ctx, tr, server.URL); err == nil || err.Error() != "subscription:timeout" {
		t.Fatal("timeout not respected", err)
	}
}
