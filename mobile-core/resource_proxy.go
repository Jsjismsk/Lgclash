package mobilecore

import (
	"errors"

	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/tunnel"
)

var errResourceProxy = errors.New("resource proxy unavailable")

// Call with mu held. Even in rule mode the resource download is proxy-only.
// Resolve GLOBAL once and pin the actual node: dialing the group again for
// a redirect or checksum could select DIRECT after a health or provider update.
func resourceProxy(host string) (C.ProxyAdapter, error) {
	if active == nil {
		return nil, errStopped
	}
	if mode := tunnel.Mode(); mode != tunnel.Rule && mode != tunnel.Global {
		return nil, errResourceProxy
	}
	meta := &C.Metadata{Type: C.INNER, NetWork: C.TCP, Host: host, DstPort: 443}
	node := active.Proxies["GLOBAL"]
	// Each group is in the profile map; the final node may be provider-only.
	for depth := 0; node != nil && depth <= len(active.Proxies); depth++ {
		switch node.Type() {
		case C.Selector, C.URLTest, C.Fallback, C.LoadBalance:
			node = node.Unwrap(meta, true)
		case C.Shadowsocks, C.ShadowsocksR, C.Snell, C.Socks5, C.Http, C.Vmess, C.Vless,
			C.Trojan, C.Hysteria, C.Hysteria2, C.WireGuard, C.Tuic, C.Ssh, C.Mieru, C.AnyTLS,
			C.Sudoku, C.Masque, C.TrustTunnel, C.ShadowQuic, C.OpenVPN, C.Tailscale,
			C.ZeroTier, C.EasyTier, C.GostRelay:
			return node, nil
		default:
			// Block direct, empty-provider placeholders, rule jumps and
			// unreviewed adapter types, regardless of their display names.
			return nil, errResourceProxy
		}
	}
	return nil, errResourceProxy
}
