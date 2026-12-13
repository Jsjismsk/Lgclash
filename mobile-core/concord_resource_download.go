package mobilecore

import (
	"context"
	"net"
	"net/http"
	"net/url"
	"path/filepath"
	"strconv"
	"time"
)

// DownloadConcordGeoData writes the validated pair into the private staging
// directory. The only socket Go can open is to Concord's loopback listener.
func DownloadConcordGeoData(home, ipURL, siteURL string, verifyHashes bool, port int, password string) error {
	if !filepath.IsAbs(home) {
		return errGeoFile
	}
	urls, err := resourceURLs(ipURL, siteURL)
	if err != nil {
		return err
	}
	client := concordResourceHTTPClient(port, password)
	if client == nil {
		return errGeoDownload
	}
	defer client.CloseIdleConnections()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	return downloadPair(ctx, client, home, urls, verifyHashes)
}

func concordResourceHTTPClient(port int, password string) *http.Client {
	if port < 1024 || port > 65535 || !resourceSecret.MatchString(password) {
		return nil
	}
	address := net.JoinHostPort("127.0.0.1", strconv.Itoa(port))
	proxy := &url.URL{Scheme: "http", Host: address, User: url.UserPassword(resourceUsername, password)}
	var dialer net.Dialer
	return newResourceHTTPClient(proxy, func(ctx context.Context, network, target string) (net.Conn, error) {
		if network != "tcp" || target != address {
			return nil, errGeoDownload
		}
		return dialer.DialContext(ctx, "tcp4", address)
	})
}
