package mobilecore

import (
	"errors"
	"net"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/metacubex/mihomo/adapter/outboundgroup"
	"github.com/metacubex/mihomo/component/process"
	"github.com/metacubex/mihomo/config"
	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/dns"
	"github.com/metacubex/mihomo/log"
)

type parsedProfile struct {
	*config.Config
	groupOrder     []string
	implicitGlobal bool
}

func parseProfile(text, home string) (*parsedProfile, error) {
	return parseWithNetwork(text, home, networkOptions{})
}

func parseWithNetwork(text, home string, opts networkOptions) (cfg *parsedProfile, err error) {
	// Never expose subscription fragments, credentials or download URLs over JNI.
	defer func() {
		if recover() != nil {
			cfg, err = nil, errProfile
		}
	}()
	if !filepath.IsAbs(home) || os.MkdirAll(home, 0700) != nil {
		return nil, errors.New("配置目录不可用")
	}
	C.SetHomeDir(home)
	raw, err := effectiveRaw(text, opts)
	if err != nil {
		return nil, err
	}
	configureGeoData(raw, home)
	if _, err := os.Stat(filepath.Join(home, "Country.mmdb")); err == nil && !raw.GeodataMode {
		useLocalAddressRules(raw.Rule)
		for _, rules := range raw.SubRules {
			useLocalAddressRules(rules)
		}
	}
	// ParseRawConfig sorts groups by dependencies in place. Save the user's
	// order first and append GLOBAL only when the profile didn't define it.
	cfg = &parsedProfile{implicitGlobal: true}
	for _, group := range raw.ProxyGroup {
		name, _ := group["name"].(string)
		cfg.groupOrder = append(cfg.groupOrder, name)
		if name == "GLOBAL" {
			cfg.implicitGlobal = false
		}
	}
	var preferred string
	if len(cfg.groupOrder) != 0 {
		preferred = cfg.groupOrder[0]
	} else if len(raw.Proxy) != 0 {
		preferred, _ = raw.Proxy[0]["name"].(string)
	}
	if cfg.implicitGlobal {
		cfg.groupOrder = append(cfg.groupOrder, "GLOBAL")
	}
	if len(raw.ProxyGroup) == 0 && len(raw.ProxyProvider) != 0 {
		raw.ProxyGroup = []map[string]any{{"name": "GLOBAL", "type": "select", "include-all": true}}
	}
	cfg.Config, err = config.ParseRawConfig(raw)
	if err != nil {
		return nil, errProfile
	}
	if cfg.DNS.Enable && !validUpstreams(cfg.DNS, opts.listenAddress()) {
		release(cfg)
		return nil, errNetwork
	}
	// Mihomo's implicit GLOBAL selector defaults to DIRECT. Prefer the profile's
	// first policy group or first node until the user explicitly switches it.
	if sel, ok := cfg.Proxies["GLOBAL"].Adapter().(*outboundgroup.Selector); ok && cfg.implicitGlobal && preferred != "" {
		_ = sel.Set(preferred)
	}
	return cfg, nil
}

// Check after parsing so plain, encrypted and policy-specific DNS endpoints
// cannot point back to either virtual TUN address.
func validUpstreams(c *config.DNS, listen string) bool {
	endpoint, _ := netip.ParseAddrPort(listen)
	sets := [][]dns.NameServer{c.NameServer, c.DefaultNameserver, c.Fallback, c.DirectNameServer, c.ProxyServerNameserver}
	for _, policies := range [][]dns.Policy{c.NameServerPolicy, c.ProxyServerPolicy} {
		for _, policy := range policies {
			sets = append(sets, policy.NameServers)
		}
	}
	for _, servers := range sets {
		for _, server := range servers {
			host, port, err := net.SplitHostPort(server.Addr)
			if err != nil {
				u, err := url.Parse(server.Addr)
				if err != nil || u.Host == "" {
					continue
				}
				host, port = u.Hostname(), u.Port()
			}
			addr, err := netip.ParseAddr(host)
			if err == nil && !validDNS(addr) {
				return false
			}
			portNumber, _ := strconv.Atoi(port)
			if endpoint.IsValid() && portNumber == int(endpoint.Port()) &&
				(addr.Unmap() == endpoint.Addr().Unmap() || strings.EqualFold(strings.TrimSuffix(host, "."), "localhost")) {
				return false
			}
		}
	}
	return true
}

// Country-only MMDBs have no "private" pseudo-country. Delegate those
// matches to Mihomo's built-in LAN check instead of looking up a country.
func useLocalAddressRules(rules []string) {
	for i, rule := range rules {
		parts := strings.SplitN(rule, ",", 3)
		if len(parts) != 3 || !strings.EqualFold(strings.TrimSpace(parts[1]), "private") {
			continue
		}
		switch strings.ToUpper(strings.TrimSpace(parts[0])) {
		case "GEOIP", "SRC-GEOIP":
			rules[i] = parts[0] + ",LAN," + parts[2]
		}
	}
}

func sanitized(text string) (*config.RawConfig, error) {
	return effectiveRaw(text, networkOptions{})
}

func effectiveRaw(text string, opts networkOptions) (*config.RawConfig, error) {
	src, bypass, err := mergedConfig(text, opts)
	if err != nil {
		return nil, err
	}
	if len(src.Proxy)+len(src.ProxyProvider) == 0 {
		return nil, errors.New("配置中没有节点或节点提供器")
	}
	for _, providers := range []map[string]map[string]any{src.ProxyProvider, src.RuleProvider} {
		for _, provider := range providers {
			if err := sanitizeProvider(provider); err != nil {
				return nil, err
			}
		}
	}

	// Only transfer routing settings. Android owns TUN, ports, controllers,
	// storage paths, certificate trust, logging and service mode.
	dst := config.DefaultRawConfig()
	dst.Proxy, dst.ProxyGroup = src.Proxy, src.ProxyGroup
	dst.ProxyProvider, dst.RuleProvider = src.ProxyProvider, src.RuleProvider
	dst.Rule, dst.SubRules = src.Rule, src.SubRules
	dst.Hosts, dst.Sniffer = src.Hosts, src.Sniffer
	// Enabling sniffing alone in Mihomo otherwise installs no protocol handlers.
	if opts.Overrides.Sniffer == "on" && len(src.Sniffer.Sniff) == 0 && len(src.Sniffer.Sniffing) == 0 {
		dst.Sniffer.Sniff = map[string]config.RawSniffingConfig{
			"HTTP": {Ports: []string{"80", "8080"}},
			"TLS":  {Ports: []string{"443"}},
			"QUIC": {Ports: []string{"443"}},
		}
	}
	dst.DNS = src.DNS
	dst.DNS.Listen, dst.DNS.ListenRoutingMark = "", 0
	if dst.DNS.Enable && opts.listenAddress() != "" && opts.SystemProxy {
		addr, err := netip.ParseAddrPort(opts.listenAddress())
		if err != nil || (addr.Addr().Unmap().String() == "127.0.0.1" && int(addr.Port()) == opts.ProxyPort) {
			return nil, errNetwork
		}
	}
	if opts.TunEnabled {
		if _, err := opts.routes(src.IPv6, src.DNS.Enable, src.DNS.IPv6); err != nil {
			return nil, err
		}
	}
	dst.IPv6 = src.IPv6
	dst.DNS.IPv6 = src.IPv6 && src.DNS.IPv6
	if !dst.DNS.IPv6 {
		dst.DNS.FakeIPRange6 = ""
	} else if dst.DNS.EnhancedMode == C.DNSFakeIP && dst.DNS.FakeIPRange6 == "" {
		dst.DNS.FakeIPRange6 = "fc00:198:18::1/64"
	}
	// Only the packet size comes from tun. VpnService owns the sole TUN.
	dst.Tun.MTU = src.Tun.MTU
	if dst.Tun.MTU == 0 {
		dst.Tun.MTU = 1500
	}
	if dst.Tun.MTU < 1280 || dst.Tun.MTU > 9000 {
		return nil, errNetwork
	}
	dst.UnifiedDelay = true
	dst.TCPConcurrent = src.TCPConcurrent
	dst.GeodataMode = src.GeodataMode
	dst.LogLevel = log.SILENT
	dst.Profile = config.RawProfile{}
	dst.FindProcessMode = process.FindProcessOff
	dst.ETagSupport = false

	if len(dst.Rule) == 0 {
		dst.Rule = []string{"MATCH,GLOBAL"}
	}
	if bypass {
		local := []string{"IP-CIDR,10.0.0.0/8,DIRECT,no-resolve", "IP-CIDR,172.16.0.0/12,DIRECT,no-resolve", "IP-CIDR,192.168.0.0/16,DIRECT,no-resolve"}
		if dst.IPv6 {
			local = append(local, "IP-CIDR6,fc00::/7,DIRECT,no-resolve", "IP-CIDR6,fe80::/10,DIRECT,no-resolve")
		}
		dst.Rule = append(local, dst.Rule...)
	}
	// Explicit rules precede even LAN bypass and a YAML replacement of rules.
	dst.Rule = append(lines(opts.PrependRules), dst.Rule...)
	dst.Rule = append(lines(opts.Overrides.PrependRules), dst.Rule...)
	return dst, nil
}

func sanitizeProvider(provider map[string]any) error {
	if provider["type"] == "inline" {
		return nil
	}
	value, _ := provider["url"].(string)
	u, err := url.Parse(value)
	if provider["type"] != "http" || err != nil || u.Hostname() == "" || u.Scheme != "https" {
		return errors.New("提供器仅支持 HTTPS 链接或内联数据")
	}
	// Use Mihomo's URL-hashed path below this profile's private directory.
	for key := range provider {
		if strings.EqualFold(key, "path") || strings.EqualFold(key, "path-in-bundle") {
			delete(provider, key)
		}
	}
	provider["size-limit"] = 16 << 20
	return nil
}
