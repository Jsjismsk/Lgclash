package mobilecore

import (
	"net/netip"
	"strings"

	"github.com/metacubex/mihomo/config"
	C "github.com/metacubex/mihomo/constant"
	"go4.org/netipx"
)

// Text fields stay line-oriented across Android backups and the WebView.
// A missing list inherits its parent. "[]" explicitly removes inherited entries.
func lines(text string) []string {
	items := []string{}
	for _, line := range strings.Split(text, "\n") {
		if line = strings.TrimSpace(line); line != "" {
			items = append(items, line)
		}
	}
	return items
}

func (f overrideFields) validDNSFields() bool {
	switch f.DNSCacheAlgorithm {
	case "", "profile", "lru", "arc":
	default:
		return false
	}
	switch f.FakeIPFilterMode {
	case "", "profile", "blacklist", "whitelist", "rule":
	default:
		return false
	}
	if f.DNSListen != "" && f.DNSListen != "off" {
		endpoint, err := netip.ParseAddrPort(f.DNSListen)
		if err != nil || endpoint.Addr().Zone() != "" || !endpoint.Addr().IsLoopback() || endpoint.Port() < 1024 {
			return false
		}
	}
	for _, line := range lines(f.PrependRules) {
		if !strings.Contains(line, ",") || len(line) > 4096 {
			return false
		}
	}
	return true
}

func (o networkOptions) listenAddress() string {
	if o.Overrides.DNSListen == "off" {
		return ""
	}
	return o.Overrides.DNSListen
}

func (o networkOptions) profileRoutes(raw *config.RawConfig) ([]string, error) {
	var fakePools []netip.Prefix
	dns := raw.DNS
	if o.TunEnabled && dns.Enable && dns.EnhancedMode == C.DNSFakeIP {
		for _, pool := range []struct {
			cidr string
			ipv4 bool
		}{
			{dns.FakeIPRange, true},
			{dns.FakeIPRange6, false},
		} {
			if pool.cidr == "" || !pool.ipv4 && (!raw.IPv6 || !dns.IPv6) {
				continue
			}
			prefix, err := netip.ParsePrefix(strings.TrimSpace(pool.cidr))
			if err != nil || prefix.Addr().Is4() != pool.ipv4 || prefix.Addr().Is4In6() {
				return nil, errProfile
			}
			fakePools = append(fakePools, prefix.Masked())
		}
	}
	return o.routes(raw.IPv6, dns.Enable, dns.IPv6, fakePools...)
}

func (o networkOptions) routes(ipv6, dns, dns6 bool, fakePools ...netip.Prefix) ([]string, error) {
	if !o.TunEnabled || (!o.BypassPrivateRoute && o.RouteAddress == "" && o.RouteExcludeAddress == "") {
		return nil, nil
	}
	var builder netipx.IPSetBuilder
	include := lines(o.RouteAddress)
	if len(include) == 0 {
		include = []string{"0.0.0.0/0", "::/0"}
	}
	for _, item := range include {
		prefix, err := netip.ParsePrefix(item)
		if err != nil || prefix.Addr().Is4In6() {
			return nil, errNetwork
		}
		if ipv6 || prefix.Addr().Is4() {
			builder.AddPrefix(prefix.Masked())
		}
	}
	exclude := lines(o.RouteExcludeAddress)
	if o.BypassPrivateRoute {
		exclude = append(exclude, "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16", "fc00::/7", "fe80::/10")
	}
	for _, item := range exclude {
		prefix, err := netip.ParsePrefix(item)
		if err != nil || prefix.Addr().Is4In6() {
			return nil, errNetwork
		}
		builder.RemovePrefix(prefix.Masked())
	}
	routes, err := builder.IPSet()
	if err != nil || len(routes.Prefixes()) == 0 || len(routes.Prefixes()) > 1024 {
		return nil, errNetwork
	}
	// Keep virtual DNS endpoints and active fake-IP pools inside their owning TUN.
	// A fake-IP pool can lie inside a bypassed private network.
	if dns {
		builder.Add(netip.MustParseAddr(vpnDNS))
		if ipv6 && dns6 {
			builder.Add(netip.MustParseAddr(vpnDNS6))
		}
	}
	for _, pool := range fakePools {
		builder.AddPrefix(pool)
	}
	if dns || len(fakePools) != 0 {
		routes, err = builder.IPSet()
		if err != nil || len(routes.Prefixes()) > 1024 {
			return nil, errNetwork
		}
	}
	var result []string
	for _, prefix := range routes.Prefixes() {
		result = append(result, prefix.String())
	}
	return result, nil
}

// ValidateOptions checks a draft even when the first profile has yet to be imported.
func ValidateOptions(options string) error {
	_, err := readOptions(options)
	return err
}
