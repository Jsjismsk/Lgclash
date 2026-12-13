package mobilecore

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/tls"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"time"

	"github.com/metacubex/mihomo/component/proxydialer"
	C "github.com/metacubex/mihomo/constant"
)

// Only these public failure categories cross the Android bridge. Neither
// custom URL tokens nor proxy or redirect errors belong in user messages.
var (
	errGeoURL      = errors.New("geo:url")
	errGeoDownload = errors.New("geo:download")
	errGeoTimeout  = errors.New("geo:timeout")
	errGeoTLS      = errors.New("geo:tls")
	errGeoFile     = errors.New("geo:file")
	errGeoChecksum = errors.New("geo:checksum")
	errGeoFormat   = errors.New("geo:format")
	errGeoSize     = errors.New("geo:size")
)

const maxGeoBytes = 64 << 20

// DownloadGeoData writes only into the private staging directory created by
// Android. Keep the current VPN alive and use one concrete node for the pair,
// including HTTPS redirects and both published SHA-256 files.
func DownloadGeoData(home, ipURL, siteURL string, verifyHashes bool) (err error) {
	mu.Lock()
	defer mu.Unlock()
	defer func() {
		if recover() != nil {
			err = errGeoDownload
		}
	}()
	if active == nil || guard.Load() == nil {
		return errors.New("geo:stopped")
	}
	if !filepath.IsAbs(home) {
		return errGeoFile
	}
	urls, err := resourceURLs(ipURL, siteURL)
	if err != nil {
		return err
	}
	node, err := resourceProxy(urls[0].Hostname())
	if err != nil {
		return errors.New("geo:proxy")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	client := resourceClient(node)
	defer client.CloseIdleConnections()
	return downloadPair(ctx, client, home, urls, verifyHashes)
}

func validResourceURL(u *url.URL) bool {
	return u != nil && u.Scheme == "https" && u.Hostname() != "" && u.User == nil && u.Opaque == ""
}

func resourceURLs(ipURL, siteURL string) ([2]*url.URL, error) {
	var urls [2]*url.URL
	for i, text := range []string{ipURL, siteURL} {
		u, err := url.Parse(text)
		if err != nil || !validResourceURL(u) {
			return urls, errGeoURL
		}
		urls[i] = u
	}
	return urls, nil
}

func resourceClient(node C.ProxyAdapter) *http.Client {
	// The OS excludes this app from its own TUN. Never use DefaultTransport,
	// system proxy settings, or a rule match that could choose DIRECT.
	dialer := proxydialer.New(node, false)
	return newResourceHTTPClient(nil, dialer.DialContext)
}

func newResourceHTTPClient(proxy *url.URL, dial func(context.Context, string, string) (net.Conn, error)) *http.Client {
	var resolveProxy func(*http.Request) (*url.URL, error)
	if proxy != nil {
		resolveProxy = http.ProxyURL(proxy)
	}
	return &http.Client{
		Timeout: 90 * time.Second,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 6 || !validResourceURL(req.URL) {
				return errGeoURL
			}
			req.Header.Del("Referer")
			return nil
		},
		Transport: &http.Transport{
			Proxy: resolveProxy,
			DialContext: func(ctx context.Context, network, address string) (net.Conn, error) {
				ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
				defer cancel()
				return dial(ctx, network, address)
			},
			TLSClientConfig:        &tls.Config{MinVersion: tls.VersionTLS12},
			TLSHandshakeTimeout:    15 * time.Second,
			ResponseHeaderTimeout:  20 * time.Second,
			IdleConnTimeout:        15 * time.Second,
			MaxResponseHeaderBytes: 1 << 20,
		},
	}
}

func downloadPair(ctx context.Context, client *http.Client, home string, urls [2]*url.URL, verify bool) error {
	for i, name := range []string{"GeoIP.dat", "GeoSite.dat"} {
		u := urls[i]
		file, err := os.OpenFile(filepath.Join(home, name), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if err != nil {
			return errGeoFile
		}
		hash := sha256.New()
		err = fetchResource(ctx, client, u, io.MultiWriter(file, hash), maxGeoBytes)
		if err == nil && file.Sync() != nil {
			err = errGeoFile
		}
		if closeErr := file.Close(); err != nil {
			return err
		} else if closeErr != nil {
			return errGeoFile
		}
		if verify {
			checksum := *u
			checksum.Path += ".sha256sum"
			var buf bytes.Buffer
			if err := fetchResource(ctx, client, &checksum, &buf, 1024); err != nil {
				return err
			}
			fields := bytes.Fields(buf.Bytes())
			if len(fields) == 0 || !bytes.EqualFold(fields[0], []byte(hex.EncodeToString(hash.Sum(nil)))) {
				return errGeoChecksum
			}
		}
	}
	if ValidateGeoData(home) != nil {
		return errGeoFormat
	}
	return nil
}

func fetchResource(ctx context.Context, client *http.Client, u *url.URL, dst io.Writer, limit int64) error {
	if !validResourceURL(u) {
		return errGeoURL
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return errGeoURL
	}
	req.Header.Set("User-Agent", "Lgclash")
	resp, err := client.Do(req)
	if err != nil {
		return resourceError(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("geo:http:%d", resp.StatusCode)
	}
	if resp.ContentLength > limit {
		return errGeoSize
	}
	n, err := io.Copy(dst, io.LimitReader(resp.Body, limit+1))
	if err != nil {
		return resourceError(err)
	}
	if n == 0 || n > limit {
		return errGeoSize
	}
	return nil
}

func resourceError(err error) error {
	var cert *tls.CertificateVerificationError
	var file *os.PathError
	var network net.Error
	switch {
	case errors.Is(err, errGeoURL):
		return errGeoURL
	case errors.Is(err, context.DeadlineExceeded), errors.As(err, &network) && network.Timeout():
		return errGeoTimeout
	case errors.As(err, &cert):
		return errGeoTLS
	case errors.As(err, &file):
		return errGeoFile
	default:
		return errGeoDownload
	}
}
