package mobilecore

import (
	"context"
	"encoding/base64"
	"errors"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"regexp"
	"strings"
	"syscall"
	"time"
)

const maxIconBytes = 256 << 10

var (
	errIcon    = errors.New("无法加载策略组图标")
	iconDomain = regexp.MustCompile("^(?:[a-z0-9-]+\\.)+[a-z][a-z0-9-]*$")
	sharedIPs  = netip.MustParsePrefix("100.64.0.0/10")
)

func groupIcon(value string) string {
	value = strings.TrimSpace(value)
	if len(value) > 2048 || strings.Contains(value, "\\") {
		return ""
	}
	u, err := url.Parse(value)
	if err != nil || !validSubscriptionURL(u) || (u.Port() != "" && u.Port() != "443") {
		return ""
	}
	host := strings.ToLower(u.Hostname())
	if !iconDomain.MatchString(host) {
		return ""
	}
	for _, suffix := range []string{".localhost", ".local", ".internal", ".lan", ".home", ".home.arpa", ".onion"} {
		if strings.HasSuffix(host, suffix) || host == suffix[1:] {
			return ""
		}
	}
	u.Fragment, u.RawFragment = "", ""
	return u.String()
}

// Check the resolved socket address, rather than trusting a separate DNS
// lookup. An active session keeps its own DNS and routing policy intact.
func iconSocket(_, address string, _ syscall.RawConn) error {
	target, err := netip.ParseAddrPort(address)
	ip := target.Addr().Unmap()
	if err != nil || !ip.IsGlobalUnicast() || ip.IsPrivate() || sharedIPs.Contains(ip) {
		return errIcon
	}
	return nil
}

// DownloadGroupIcon uses the active in-process tunnel when available. Neither
// cookies nor subscriber credentials are shared with an image origin.
func DownloadGroupIcon(address string) (string, error) {
	transport := subscriptionTransport()
	defer transport.CloseIdleConnections()
	if transport.DialContext == nil {
		transport.DialContext = (&net.Dialer{Control: iconSocket}).DialContext
	}
	return fetchGroupIcon(context.Background(), transport, address)
}

func fetchGroupIcon(ctx context.Context, transport http.RoundTripper, address string) (string, error) {
	address = groupIcon(address)
	if address == "" {
		return "", errIcon
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return "", errIcon
	}
	req.Header.Set("Accept", "image/*")
	req.Header.Set("Accept-Encoding", "identity")
	client := &http.Client{Transport: transport, Timeout: 8 * time.Second,
		CheckRedirect: func(next *http.Request, via []*http.Request) error {
			if len(via) > 2 || groupIcon(next.URL.String()) == "" {
				return errIcon
			}
			next.Header.Del("Referer")
			return nil
		}}
	response, err := client.Do(req)
	if err != nil {
		return "", errIcon
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK || response.ContentLength > maxIconBytes {
		return "", errIcon
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, maxIconBytes+1))
	if err != nil || len(data) == 0 || len(data) > maxIconBytes {
		return "", errIcon
	}
	return base64.StdEncoding.EncodeToString(data), nil
}
