package mobilecore

import (
	"encoding/base64"
	"io"
	"net/http"
	"strings"
	"testing"
)

type iconTransport func(*http.Request) (*http.Response, error)

func (f iconTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	return f(req)
}

func TestGroupIconAddress(t *testing.T) {
	for _, bad := range []string{"http://example.invalid/a", "https://example.invalid:8443/a", "https://127.0.0.1/a", "https://[::1]/a",
		"https://user:pass@example.invalid/a", "https://router.local/a", "https://example.invalid\\@other.invalid/a", "file:///example"} {
		if groupIcon(bad) != "" {
			t.Fatal("accepted unsafe icon")
		}
	}
	for _, bad := range []string{"127.0.0.1:443", "169.254.169.254:443", "192.168.1.1:443", "[::1]:443", "[fd00::1]:443"} {
		if iconSocket("tcp", bad, nil) == nil {
			t.Fatal("accepted non-public target")
		}
	}
	if iconSocket("tcp", "1.1.1.1:443", nil) != nil {
		t.Fatal("rejected public target")
	}
}

func TestGroupIconDownload(t *testing.T) {
	const icon = "https://icons.example.invalid/group?token=private"
	for _, body := range []string{"\x89PNG\r\n\x1a\n", "", strings.Repeat("a", maxIconBytes+1)} {
		tr := iconTransport(func(req *http.Request) (*http.Response, error) {
			if req.URL.String() != icon || req.Referer() != "" || req.Header.Get("Cookie") != "" || req.Header.Get("Authorization") != "" {
				t.Fatal("unexpected image request")
			}
			return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(body)), ContentLength: -1}, nil
		})
		got, err := fetchGroupIcon(t.Context(), tr, icon)
		if len(body) == 0 || len(body) > maxIconBytes {
			if err == nil || strings.Contains(err.Error(), "private") || got != "" {
				t.Fatal("bad payload or credentials leaked")
			}
		} else if err != nil || got != base64.StdEncoding.EncodeToString([]byte(body)) {
			t.Fatal("image lost")
		}
	}
}
