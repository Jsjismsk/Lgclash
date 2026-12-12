package mobilecore

import (
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"github.com/metacubex/mihomo/adapter/outboundgroup"
	"github.com/metacubex/mihomo/component/process"
	"github.com/metacubex/mihomo/config"
	C "github.com/metacubex/mihomo/constant"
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
	raw, err := sanitized(text)
	if err != nil {
		return nil, err
	}
	opts.apply(raw)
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
	// Mihomo's implicit GLOBAL selector defaults to DIRECT. Prefer the profile's
	// first policy group or first node until the user explicitly switches it.
	if sel, ok := cfg.Proxies["GLOBAL"].Adapter().(*outboundgroup.Selector); ok && cfg.implicitGlobal && preferred != "" {
		_ = sel.Set(preferred)
	}
	return cfg, nil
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
	src, err := config.UnmarshalRawConfig([]byte(text))
	if err != nil {
		return nil, errProfile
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
	// storage paths, certificate trust, logging, IPv6 policy and service mode.
	dst := config.DefaultRawConfig()
	dst.Proxy, dst.ProxyGroup = src.Proxy, src.ProxyGroup
	dst.ProxyProvider, dst.RuleProvider = src.ProxyProvider, src.RuleProvider
	dst.Rule, dst.SubRules = src.Rule, src.SubRules
	dst.Hosts, dst.Sniffer = src.Hosts, src.Sniffer
	dst.DNS = src.DNS
	dst.DNS.Enable = true
	dst.DNS.IPv6 = false
	dst.DNS.Listen, dst.DNS.ListenRoutingMark = "", 0
	dst.IPv6 = false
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
