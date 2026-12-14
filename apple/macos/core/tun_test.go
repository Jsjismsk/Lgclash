//go:build darwin

package main

import (
	"context"
	"errors"
	"io"
	"net"
	"net/netip"
	"os"
	"testing"
	"time"

	"github.com/metacubex/mihomo/config"
	LC "github.com/metacubex/mihomo/listener/config"
	"golang.org/x/sys/unix"
)

func TestTunnelRequest(t *testing.T) {
	cfg := LC.Tun{MTU: 1500, DNSMode: "native", Inet4Address: []netip.Prefix{netip.MustParsePrefix("198.19.1.0/30")}, Inet6Address: []netip.Prefix{netip.MustParsePrefix("2001:db8::/64")}}
	req, err := tunnelRequest(&cfg)
	if err != nil || req != [8]byte{2, 3, 5, 220, 198, 19, 1, 1} || cfg.Inet4Address[0].String() != "198.19.1.1/30" || cfg.Inet6Address[0].String() != "fdfe:dcba:9876::1/126" {
		t.Fatalf("unexpected TUN parameters: %v %v", req, err)
	}
	cfg.Inet4Address[0] = netip.MustParsePrefix("192.0.2.1/30")
	cfg.Inet6Address = nil
	cfg.DNSMode = "disabled"
	if req, err := tunnelRequest(&cfg); err != nil || req != [8]byte{2, 0, 5, 220, 198, 18, 0, 1} {
		t.Fatalf("invalid device request: %v", req)
	}
	cfg.MTU = 1279
	if _, err := tunnelRequest(&cfg); err == nil {
		t.Fatal("accepted invalid MTU")
	}
}

func TestTunnelDNSHijack(t *testing.T) {
	for _, enabled := range []bool{true, false} {
		initial := []byte("{}")
		if !enabled {
			initial = []byte("dns: {enable: false}")
		}
		b, err := enableTUN(initial, nil)
		if err != nil {
			t.Fatal(err)
		}
		raw, err := config.UnmarshalRawConfig(b)
		if err != nil {
			t.Fatal(err)
		}
		if raw.DNS.Enable != enabled || (raw.Tun.DNSMode == "native") != enabled || (len(raw.Tun.DNSHijack) > 0) != enabled ||
			!raw.Tun.AutoDetectInterface || !raw.Tun.AutoRoute || raw.Tun.FileDescriptor != 0 {
			t.Fatalf("inconsistent DNS capture settings: %+v", raw.Tun)
		}
	}
}

func TestTunnelRejectsForeignFD(t *testing.T) {
	fds, err := unix.Socketpair(unix.AF_UNIX, unix.SOCK_STREAM, 0)
	if err != nil {
		t.Fatal(err)
	}
	var pair [2]*net.UnixConn
	for i, fd := range fds {
		f := os.NewFile(uintptr(fd), "lease")
		conn, err := net.FileConn(f)
		f.Close()
		if err != nil {
			t.Fatal(err)
		}
		defer conn.Close()
		pair[i] = conn.(*net.UnixConn)
	}
	reader, writer, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	defer reader.Close()
	defer writer.Close()
	errs := make(chan error, 1)
	go func() {
		var req [8]byte
		_, err := io.ReadFull(pair[1], req[:])
		if err == nil {
			_, _, err = pair[1].WriteMsgUnix([]byte{2}, unix.UnixRights(int(writer.Fd())), nil)
		}
		writer.Close()
		errs <- err
	}()
	cfg := LC.Tun{MTU: 1500}
	req, err := tunnelRequest(&cfg)
	if err != nil {
		t.Fatal(err)
	}
	if err := bindTUN(context.Background(), pair[0], &cfg, req); err != errTunSetup || cfg.FileDescriptor != 0 {
		t.Fatalf("accepted a non-utun descriptor: %v", err)
	}
	if err := <-errs; err != nil {
		t.Fatal(err)
	}
	reader.SetReadDeadline(time.Now().Add(time.Second))
	if _, err := reader.Read(make([]byte, 1)); !errors.Is(err, io.EOF) {
		t.Fatal("received descriptor leaked", err)
	}
}
