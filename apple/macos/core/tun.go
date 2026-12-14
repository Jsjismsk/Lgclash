package main

import (
	"context"
	"encoding/binary"
	"errors"
	"net"
	"net/netip"
	"strconv"
	"strings"
	"time"

	LC "github.com/metacubex/mihomo/listener/config"
	"go.yaml.in/yaml/v3"
	"golang.org/x/sys/unix"
)

const tunSocket = "/private/var/run/com.liquidglassproxy.apple.tun.sock"

// A loopback proxy cannot resolve the synthetic answers owned by another
// tunnel. Retain the profile's resolvers and policies, but do not claim its
// address pool for the lifetime of this mixed-port session.
func avoidFakeIPCollision(root *yaml.Node) {
	dns := field(root, "dns")
	if dns != nil && dns.Kind == yaml.AliasNode {
		dns = dns.Alias
	}
	if mode := field(dns, "enhanced-mode"); mode != nil && mode.Value == "fake-ip" {
		setField(dns, "enhanced-mode", "redir-host")
	}
}

func enableTUN(profile []byte, root *yaml.Node) ([]byte, error) {
	// Preserve ordered nameserver policies across the TUN override.
	var document yaml.Node
	if err := yaml.Unmarshal(profile, &document); err != nil {
		return nil, err
	}
	if len(document.Content) != 1 || document.Content[0].Kind != yaml.MappingNode {
		return nil, errProfile
	}
	prepared := document.Content[0]
	settings := map[string]any{
		"enable":                true,
		"mtu":                   1500,
		"auto-route":            true,
		"auto-detect-interface": true,
	}
	if source := field(root, "tun"); source != nil {
		var original struct {
			MTU int `yaml:"mtu"`
		}
		if err := source.Decode(&original); err != nil || original.MTU != 0 && (original.MTU < 1280 || original.MTU > 9000) {
			return nil, errors.New("TUN MTU 必须在 1280 到 9000 之间。")
		}
		if original.MTU != 0 {
			settings["mtu"] = original.MTU
		}
	}
	// A node-only subscription has no DNS mapping. Capture its DNS in TUN
	// so domain rules still see hostnames, without replacing explicit settings.
	if field(prepared, "dns") == nil {
		setField(prepared, "dns", map[string]any{
			"enable": true, "enhanced-mode": "fake-ip",
			"nameserver":              []string{"system"},
			"proxy-server-nameserver": []string{"system"},
			"fake-ip-filter":          []string{"localhost", "+.lan", "+.local"},
		})
	}
	// A disabled Mihomo DNS service cannot answer redirected queries.
	// Preserve that choice and let the system use its existing resolver.
	var dns struct {
		Enable bool `yaml:"enable"`
	}
	if err := field(prepared, "dns").Decode(&dns); err != nil {
		return nil, errValidation
	}
	if dns.Enable {
		settings["dns-mode"] = "native"
		settings["dns-hijack"] = []string{"any:53"}
	} else {
		settings["dns-mode"] = "disabled"
		settings["dns-hijack"] = []string{}
	}
	setField(prepared, "tun", settings)
	return yaml.Marshal(prepared)
}

// The privileged helper never sees the profile. Match the interface to
// Mihomo's fake IP subnet inside the reserved benchmark range. A custom
// fake-IP pool outside that block still resolves normally but cannot choose
// an arbitrary privileged interface address.
func tunnelRequest(cfg *LC.Tun) ([8]byte, error) {
	var request [8]byte
	if cfg.MTU < 1280 || cfg.MTU > 9000 {
		return request, errors.New("TUN MTU 必须在 1280 到 9000 之间。")
	}
	request[0] = 2
	if len(cfg.Inet6Address) != 0 {
		cfg.Inet6Address = []netip.Prefix{netip.MustParsePrefix("fdfe:dcba:9876::1/126")}
		request[1] |= 1
	}
	if cfg.DNSMode == "native" {
		request[1] |= 2
	}
	binary.BigEndian.PutUint16(request[2:4], uint16(cfg.MTU))
	ip := [4]byte{198, 18, 0, 1}
	if len(cfg.Inet4Address) != 0 && netip.MustParsePrefix("198.18.0.0/15").Contains(cfg.Inet4Address[0].Addr()) {
		ip = cfg.Inet4Address[0].Addr().As4()
		ip[3] = ip[3]&0xfc | 1
	}
	cfg.Inet4Address = []netip.Prefix{netip.PrefixFrom(netip.AddrFrom4(ip), 30)}
	copy(request[4:], ip[:])
	return request, nil
}

var errTunUnavailable = errors.New("无法连接 TUN 服务，请在设置中检查或修复服务。")
var errTunSetup = errors.New("Mihomo 未能创建 TUN 网卡或设置系统路由。请检查管理员权限以及其他 VPN。")

// The utun descriptor is owned by sing-tun after ApplyConfig. The separate
// Unix connection is a lease on the system routes and temporary DNS settings.
func requestTUN(ctx context.Context, cfg *LC.Tun) (*net.UnixConn, error) {
	request, err := tunnelRequest(cfg)
	if err != nil {
		return nil, err
	}
	dialer := net.Dialer{Timeout: 3 * time.Second}
	conn, err := dialer.DialContext(ctx, "unix", tunSocket)
	if err != nil {
		return nil, errTunUnavailable
	}
	lease := conn.(*net.UnixConn)
	raw, err := lease.SyscallConn()
	var trusted bool
	if err == nil {
		err = raw.Control(func(fd uintptr) {
			peer, check := unix.GetsockoptXucred(int(fd), unix.SOL_LOCAL, unix.LOCAL_PEERCRED)
			trusted = check == nil && peer.Uid == 0
		})
	}
	if err != nil || !trusted {
		lease.Close()
		return nil, errTunUnavailable
	}
	if err = bindTUN(ctx, lease, cfg, request); err != nil {
		lease.Close()
		return nil, err
	}
	return lease, nil
}

func bindTUN(ctx context.Context, lease *net.UnixConn, cfg *LC.Tun, request [8]byte) error {
	if err := lease.SetDeadline(time.Now().Add(10 * time.Second)); err != nil {
		return errTunUnavailable
	}
	stop := context.AfterFunc(ctx, func() { _ = lease.Close() })
	defer stop()
	if _, err := lease.Write(request[:]); err != nil {
		return errTunUnavailable
	}
	fd, err := readTunnelFD(lease)
	if err != nil {
		return err
	}
	// SYSPROTO_CONTROL / UTUN_OPT_IFNAME. No device name comes from a profile.
	name, err := unix.GetsockoptString(fd, 2, 2)
	_, indexErr := strconv.ParseUint(strings.TrimPrefix(name, "utun"), 10, 16)
	if err != nil || !strings.HasPrefix(name, "utun") || indexErr != nil || lease.SetDeadline(time.Time{}) != nil {
		unix.Close(fd)
		return errTunSetup
	}
	cfg.AutoRoute, cfg.AutoDetectInterface = true, true
	cfg.Device, cfg.FileDescriptor = name, fd
	// The inherited control socket is configured by its owner.
	cfg.RecvMsgX, cfg.SendMsgX = false, false
	return nil
}

func readTunnelFD(lease *net.UnixConn) (int, error) {
	var response [1]byte
	oob := make([]byte, unix.CmsgSpace(4))
	n, control, flags, _, err := lease.ReadMsgUnix(response[:], oob)
	if err != nil {
		if timeout, ok := err.(net.Error); ok && timeout.Timeout() {
			return -1, errors.New("TUN 服务未响应，请断开其他会话或在设置中修复服务。")
		}
		return -1, errTunSetup
	}
	messages, err := unix.ParseSocketControlMessage(oob[:control])
	if err != nil || len(messages) != 1 {
		return -1, errTunSetup
	}
	fds, err := unix.ParseUnixRights(&messages[0])
	if err != nil {
		return -1, errTunSetup
	}
	if n != 1 || response[0] != 2 || flags&unix.MSG_CTRUNC != 0 || len(fds) != 1 || fds[0] < 3 {
		for _, fd := range fds {
			_ = unix.Close(fd)
		}
		return -1, errTunSetup
	}
	unix.CloseOnExec(fds[0])
	return fds[0], nil
}
