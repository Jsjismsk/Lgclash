package main

import (
	"context"
	"encoding/binary"
	"errors"
	"net"
	"time"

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
	var prepared map[string]any
	if err := yaml.Unmarshal(profile, &prepared); err != nil {
		return nil, err
	}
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
	if prepared["dns"] == nil {
		prepared["dns"] = map[string]any{
			"enable": true, "enhanced-mode": "fake-ip",
			"nameserver":              []string{"system"},
			"proxy-server-nameserver": []string{"system"},
			"fake-ip-filter":          []string{"localhost", "+.lan", "+.local"},
		}
	}
	prepared["tun"] = settings
	return yaml.Marshal(prepared)
}

// The service monitors this connection. Closing it tears down the session,
// even if the UI or this adapter crashes without sending a stop request.
func requestTUN(ctx context.Context, port int, token string) (*net.UnixConn, error) {
	unavailable := errors.New("无法连接 TUN 服务，请在设置中检查或修复服务。")
	dialer := net.Dialer{Timeout: 3 * time.Second}
	conn, err := dialer.DialContext(ctx, "unix", tunSocket)
	if err != nil {
		return nil, unavailable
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
		return nil, unavailable
	}
	var request [35]byte
	request[0] = 1
	binary.BigEndian.PutUint16(request[1:3], uint16(port))
	copy(request[3:], token)
	if _, err := lease.Write(request[:]); err != nil {
		lease.Close()
		return nil, unavailable
	}
	return lease, nil
}
