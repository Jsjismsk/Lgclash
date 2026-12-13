//go:build mihomo_overlay && with_gvisor && (darwin || linux)

package mobilecore

import (
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"sync/atomic"
	"syscall"
	"testing"
	"time"
)

func reserveTestProxy(t *testing.T, tun bool) *net.TCPAddr {
	t.Helper()
	prev := network
	t.Cleanup(func() { Stop(); network = prev })
	busy, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer busy.Close()
	addr := busy.Addr().(*net.TCPAddr)
	opts := fmt.Sprintf(`{"concurrent":"profile","tunEnabled":%t,"systemProxy":true,"proxyPort":%d}`, tun, addr.Port)
	if err := ConfigureNetwork(opts); err != nil {
		t.Fatal(err)
	}
	if ReserveProxy() != errProxyPort || systemProxy != nil {
		t.Fatal("port conflict was not caught before VPN establishment")
	}
	_ = busy.Close()
	if err := ReserveProxy(); err != nil {
		t.Fatal(err)
	}
	if systemProxy.listener.Addr().String() != addr.String() || ConfigureNetwork(opts) != errRunning {
		t.Fatal("the advertised loopback endpoint must remain fixed")
	}
	return addr
}

func TestSystemProxyRollback(t *testing.T) {
	addr := reserveTestProxy(t, true)
	// Fail TUN creation while Android is still advertising the reserved port.
	if Start(sample, t.TempDir(), 1<<31-1, guardFunc(func(int64) bool { return true }), "rule") == nil ||
		active != nil || guard.Load() != nil || systemProxy == nil {
		t.Fatal("incomplete rollback or prematurely released port")
	}
	Stop()
	if err := ReserveProxy(); err != nil {
		t.Fatal(err)
	}
	Stop() // VPN establishment failed before Start.
	if err := ConfigureNetwork(fmt.Sprintf(`{"concurrent":"profile","proxyPort":%d}`, addr.Port)); err != nil {
		t.Fatal(err)
	}
	if ReserveProxy() != nil || systemProxy != nil {
		t.Fatal("TUN alone must not bind a proxy")
	}
	l, err := net.Listen("tcp4", addr.String())
	if err != nil {
		t.Fatal(err)
	}
	_ = l.Close()
}

func TestSystemProxyRelay(t *testing.T) {
	for _, tun := range []bool{false, true} {
		t.Run(fmt.Sprintf("tun=%t", tun), func(t *testing.T) {
			addr := reserveTestProxy(t, tun)
			release := holdOwner(t, func(protocol int64, src []byte, sport int64, dst []byte, dport int64) int64 {
				if protocol == syscall.IPPROTO_TCP && net.IP(src).IsLoopback() && sport > 0 &&
					net.IP(dst).IsLoopback() && dport == int64(addr.Port) {
					return 10125
				}
				return -1
			})
			var protected atomic.Int32
			guard := guardFunc(func(fd int64) bool { protected.Add(1); return fd > 0 })
			const profile = "authentication: [user:pass]\nallow-lan: true\n" + sample
			if err := Start(profile, t.TempDir(), int64(vpnPair(t)[0]), guard, "direct"); err != nil {
				t.Fatal(err)
			}
			if (device != nil) != tun {
				t.Fatal("wrong packet engine state")
			}
			handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				_, _ = io.WriteString(w, "ok")
			})
			for _, start := range []func(http.Handler) *httptest.Server{httptest.NewServer, httptest.NewTLSServer} {
				server := start(handler)
				defer server.Close()
				client := server.Client()
				client.Timeout = 3 * time.Second
				tr := client.Transport.(*http.Transport)
				tr.Proxy = http.ProxyURL(&url.URL{Scheme: "http", Host: addr.String()})
				resp, err := client.Get(server.URL)
				if err != nil {
					t.Fatal(err)
				}
				body, err := io.ReadAll(resp.Body)
				_ = resp.Body.Close()
				if err != nil || resp.StatusCode != 200 || string(body) != "ok" {
					t.Fatalf("relay failed: %v %v", resp.Status, err)
				}
			}
			release()
			log := readRequests(t, "normal", 0)
			if protected.Load() < 2 || log.NormalCount != 2 || (*log.Items)[0].UID != 10125 || (*log.Items)[1].UID != 10125 {
				t.Fatalf("missing protection or attribution: %s", RequestLog("normal", 0))
			}
			idle, err := net.DialTimeout("tcp4", addr.String(), time.Second)
			if err != nil {
				t.Fatal(err)
			}
			defer idle.Close()
			_, _ = io.WriteString(idle, "GET ")
			Stop()
			_ = idle.SetReadDeadline(time.Now().Add(time.Second))
			if _, err := idle.Read(make([]byte, 1)); err == nil || err != io.EOF && !errors.Is(err, syscall.ECONNRESET) {
				t.Fatalf("idle client not closed: %v", err)
			}
			if err := ReserveProxy(); err != nil {
				t.Fatal(err)
			}
		})
	}
}
