package mobilecore

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/metacubex/mihomo/listener/inner"
	"github.com/metacubex/mihomo/tunnel"
)

const subscriptionTimeout = 20 * time.Second

// SubscriptionResponse keeps compressed and legacy-encoded data in bytes
// until the platform decoder has enforced both size limits.
type SubscriptionResponse struct {
	Data        []byte
	UserInfo    string
	ContentType string
}

var errSubscriptionRedirect = errors.New("subscription:redirect")
var errSubscriptionDownload = errors.New("subscription:download")

// DownloadSubscription is called on Android's serialized runtime worker.
// Our app is excluded from its own VPN. Use the active Mihomo tunnel directly,
// even when no system proxy port is published, without opening a new listener.
func DownloadSubscription(address string) (response *SubscriptionResponse, err error) {
	defer func() {
		if recover() != nil {
			response, err = nil, errSubscriptionDownload
		}
	}()
	transport := subscriptionTransport()
	defer transport.CloseIdleConnections()
	return fetchSubscriptionBytes(context.Background(), transport, address)
}

func subscriptionTransport() *http.Transport {
	mu.Lock()
	session := active
	mu.Unlock()
	transport := &http.Transport{
		DisableCompression:     true,
		TLSClientConfig:        &tls.Config{MinVersion: tls.VersionTLS12},
		MaxResponseHeaderBytes: 1 << 20,
	}
	if session != nil {
		transport.DialContext = func(ctx context.Context, network, addr string) (net.Conn, error) {
			host, _, err := net.SplitHostPort(addr)
			if err != nil {
				return nil, err
			}
			if strings.EqualFold(host, "localhost") || net.ParseIP(host).IsLoopback() {
				return (&net.Dialer{}).DialContext(ctx, network, addr)
			}
			mu.Lock()
			defer mu.Unlock()
			if active != session {
				return nil, errStopped
			}
			return inner.HandleTcp(tunnel.Tunnel, addr, "")
		}
	}
	return transport
}

func validSubscriptionURL(u *url.URL) bool {
	if !validResourceURL(u) {
		return false
	}
	if p := u.Port(); p != "" {
		value, err := strconv.ParseUint(p, 10, 16)
		if err != nil || value == 0 {
			return false
		}
	}
	return true
}

func fetchSubscriptionBytes(ctx context.Context, transport http.RoundTripper, address string) (*SubscriptionResponse, error) {
	ctx, cancel := context.WithTimeout(ctx, subscriptionTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil || !validSubscriptionURL(req.URL) {
		return nil, errSubscriptionFormat
	}
	req.Header.Set("User-Agent", subscriptionUserAgent)
	req.Header.Set("Accept", "application/yaml, text/yaml, text/plain, application/json, */*")
	req.Header.Set("Accept-Encoding", "gzip, deflate")
	var result SubscriptionResponse
	quota := func(response *http.Response) {
		for _, key := range []string{"Subscription-Userinfo", "X-Amz-Meta-Subscription-Userinfo"} {
			if value := response.Header.Get(key); value != "" {
				result.UserInfo = value
				return
			}
		}
	}
	client := &http.Client{Transport: transport, CheckRedirect: func(next *http.Request, chain []*http.Request) error {
		if len(chain) >= 8 || !validSubscriptionURL(next.URL) {
			return errSubscriptionRedirect
		}
		next.Header.Del("Referer")
		quota(next.Response)
		return nil
	}}
	resp, err := client.Do(req)
	if err != nil {
		return nil, subscriptionDownloadError(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 || resp.StatusCode == http.StatusPartialContent {
		return nil, fmt.Errorf("subscription:http:%d", resp.StatusCode)
	}
	if resp.ContentLength > maxSubscriptionBytes {
		return nil, errSubscriptionTooLarge
	}
	result.Data, err = io.ReadAll(io.LimitReader(resp.Body, maxSubscriptionBytes+1))
	if err != nil {
		return nil, subscriptionDownloadError(err)
	}
	if len(result.Data) > maxSubscriptionBytes {
		return nil, errSubscriptionTooLarge
	}
	if len(result.Data) == 0 {
		return nil, errSubscriptionEmpty
	}
	quota(resp)
	result.ContentType = resp.Header.Get("Content-Type")
	return &result, nil
}

func subscriptionDownloadError(err error) error {
	var cert *tls.CertificateVerificationError
	var dns *net.DNSError
	var network net.Error
	switch {
	case errors.Is(err, errSubscriptionRedirect):
		return errSubscriptionRedirect
	case errors.Is(err, context.DeadlineExceeded), errors.As(err, &network) && network.Timeout():
		return errors.New("subscription:timeout")
	case errors.As(err, &cert):
		return errors.New("subscription:tls")
	case errors.As(err, &dns):
		return errors.New("subscription:dns")
	default:
		return errSubscriptionDownload
	}
}
