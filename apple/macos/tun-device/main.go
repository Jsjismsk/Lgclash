//go:build darwin

// lgclash-device is the only Go code run by launchd as root. It does not
// import Mihomo or read profiles, paths, connection secrets or shell commands.
// It owns one utun and its temporary SystemConfiguration DNS registration.
package main

import (
	"encoding/binary"
	"errors"
	"io"
	"net"
	"net/netip"
	"os"
	"time"

	tun "github.com/metacubex/sing-tun"
	"golang.org/x/sys/unix"
)

func main() {
	if os.Getuid() != 0 || os.Geteuid() != 0 || len(os.Args) != 1 {
		os.Exit(1)
	}
	conn, err := net.FileConn(os.Stdin)
	if err != nil {
		os.Exit(1)
	}
	if lease, ok := conn.(*net.UnixConn); !ok || serve(lease, createDevice) != nil {
		os.Exit(1)
	}
}

type device interface {
	io.Closer
	DeviceFD() int
}

func createDevice(options tun.Options) (device, error) {
	options.Name = tun.CalculateInterfaceName("utun")
	dev, err := tun.New(options)
	if err != nil {
		return nil, err
	}
	// Only the build's private sing-tun copy exports the fd getter.
	broker, ok := dev.(device)
	if !ok {
		_ = dev.Close()
		return nil, errors.New("device descriptor unavailable")
	}
	return broker, nil
}

// Protocol v2: flags (IPv6 and native DNS), MTU, and an IPv4 address.
// A client cannot supply a route, DNS upstream, interface name or arbitrary IP.
func optionsFor(request [8]byte) (tun.Options, error) {
	mtu := binary.BigEndian.Uint16(request[2:4])
	addr := netip.AddrFrom4([4]byte(request[4:]))
	if request[0] != 2 || request[1] & ^byte(3) != 0 || mtu < 1280 || mtu > 9000 ||
		!netip.MustParsePrefix("198.18.0.0/15").Contains(addr) || request[7]&3 != 1 {
		return tun.Options{}, errors.New("invalid tunnel parameters")
	}
	opts := tun.Options{
		MTU: uint32(mtu), AutoRoute: true, DNSMode: tun.DNSModeDisabled,
		Inet4Address: []netip.Prefix{netip.PrefixFrom(addr, 30)},
	}
	if request[1]&1 != 0 {
		opts.Inet6Address = []netip.Prefix{netip.MustParsePrefix("fdfe:dcba:9876::1/126")}
	}
	if request[1]&2 != 0 {
		opts.DNSMode = tun.DNSModeNative
	}
	return opts, nil
}

func serve(lease *net.UnixConn, create func(tun.Options) (device, error)) error {
	defer lease.Close()
	if err := lease.SetDeadline(time.Now().Add(5 * time.Second)); err != nil {
		return err
	}
	var request [8]byte
	if _, err := io.ReadFull(lease, request[:]); err != nil {
		return err
	}
	opts, err := optionsFor(request)
	if err != nil {
		return err
	}
	dev, err := create(opts)
	if err != nil {
		return err
	}
	defer dev.Close()
	if _, _, err := lease.WriteMsgUnix([]byte{2}, unix.UnixRights(dev.DeviceFD()), nil); err != nil {
		return err
	}
	if err := lease.SetDeadline(time.Time{}); err != nil {
		return err
	}
	// The unprivileged caller owns packet I/O. EOF or any further input
	// releases the broker's reference and removes the temporary resolver.
	var end [1]byte
	_, _ = lease.Read(end[:])
	return nil
}
