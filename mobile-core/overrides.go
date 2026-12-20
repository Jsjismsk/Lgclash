package mobilecore

import (
	"encoding/json"
	"errors"
	"io"
	"net/netip"
	"strings"

	"github.com/metacubex/mihomo/component/age"
	"github.com/metacubex/mihomo/config"
	"go.yaml.in/yaml/v3"
)

type overrideFields struct {
	IPv6, DNSIPv6, DNSEnabled, Concurrent, Sniffer                string
	DNSMode, DNS                                                  string
	DNSListen, DNSUseHosts, DNSUseSystemHosts                     string
	DNSRespectRules, DNSPreferH3, DNSCacheAlgorithm               string
	FakeIPFilter, FakeIPFilterMode, DefaultNameserver             string
	Nameserver, Fallback, ProxyServerNameserver, DirectNameserver string
	PrependRules                                                  string
	MTU                                                           int
}

type networkOptions struct {
	TunEnabled, SystemProxy                                        bool
	ProxyPort                                                      int
	TunStack, CongestionControl, RouteAddress, RouteExcludeAddress string
	DNSHijack, BypassPrivateRoute                                  bool
	Overrides                                                      profileOverrides
}

type profileOverrides struct {
	overrideFields
	Enabled, BypassLAN bool
	YAML               string
	RuleSources        []ruleSource
	Chain              []string
}

// Existing installations and callers without Android network settings use TUN.
var defaultNetwork = networkOptions{TunEnabled: true, ProxyPort: 7890}
var network = defaultNetwork
var errNetwork = errors.New("无效的网络设置")
var errPatch = errors.New("覆写内容无效或包含不支持的配置项")

func (f overrideFields) valid() bool {
	for _, mode := range []string{f.IPv6, f.DNSIPv6, f.DNSEnabled, f.Concurrent, f.Sniffer,
		f.DNSUseHosts, f.DNSUseSystemHosts, f.DNSRespectRules, f.DNSPreferH3} {
		switch mode {
		case "", "profile", "on", "off":
		default:
			return false
		}
	}
	switch f.DNSMode {
	case "", "profile", "redir-host", "fake-ip", "normal":
	default:
		return false
	}
	if f.MTU != 0 && (f.MTU < 1280 || f.MTU > 9000) {
		return false
	}
	if f.DNS != "" {
		addr, err := netip.ParseAddr(f.DNS)
		if err != nil || !validDNS(addr) {
			return false
		}
	}
	return f.validDNSFields()
}

func validDNS(addr netip.Addr) bool {
	addr = addr.Unmap()
	return addr.Zone() == "" && !addr.IsUnspecified() && !addr.IsMulticast() &&
		(!addr.Is4() || (addr.As4()[0] > 0 && addr.As4()[0] < 224)) &&
		addr.String() != vpnDNS && addr.String() != vpnDNS6 && addr.String() != vpnAddr && addr.String() != vpnAddr6
}

func readOptions(options string) (networkOptions, error) {
	o := defaultNetwork
	// Existing per-profile records predate the switch. The old device-wide
	// override fields are deliberately absent from networkOptions.
	o.Overrides.Enabled = true
	if !strings.HasPrefix(strings.TrimSpace(options), "{") || json.Unmarshal([]byte(options), &o) != nil ||
		(!o.TunEnabled && !o.SystemProxy) || o.ProxyPort < 1024 || o.ProxyPort > 65535 ||
		len(o.Overrides.YAML) > 128<<10 {
		return networkOptions{}, errNetwork
	}
	if !o.Overrides.Enabled {
		o.Overrides = profileOverrides{}
	} else if !o.Overrides.valid() {
		return networkOptions{}, errNetwork
	}
	switch o.CongestionControl {
	case "", "cubic", "reno", "bbr", "bbr3":
	default:
		return networkOptions{}, errNetwork
	}
	switch o.TunStack {
	case "", "gvisor", "mixed", "system", "mips":
	default:
		return networkOptions{}, errNetwork
	}
	if _, err := o.routes(true, false, false); err != nil {
		return networkOptions{}, err
	}
	return o, nil
}

// ConfigureNetwork is serialized with Start and offline delay tests by ProxyRuntime.
func ConfigureNetwork(options string) error {
	mu.Lock()
	defer mu.Unlock()
	if active != nil || systemProxy != nil {
		return errRunning
	}
	o, err := readOptions(options)
	if err != nil {
		return err
	}
	network = o
	return nil
}

// NetworkPlan exposes only non-sensitive fields. VpnService and the packet
// engine use the same profile snapshot and resolve the same precedence order.
func NetworkPlan(text, options string) (result string, err error) {
	defer func() {
		if recover() != nil {
			result, err = "", errProfile
		}
	}()
	o, err := readOptions(options)
	if err != nil {
		return "", err
	}
	raw, err := effectiveRaw(text, o)
	if err != nil {
		return "", err
	}
	plan := map[string]any{
		"tunEnabled": o.TunEnabled, "systemProxy": o.SystemProxy, "proxyPort": o.ProxyPort,
		"dnsHijack": o.TunEnabled && raw.DNS.Enable && o.DNSHijack,
		"ipv6":      raw.IPv6, "dnsIpv6": raw.DNS.Enable && raw.DNS.IPv6,
		"dnsEnabled": raw.DNS.Enable, "dnsMode": raw.DNS.EnhancedMode.String(),
		"dnsUseHosts": raw.DNS.UseHosts, "dnsUseSystemHosts": raw.DNS.UseSystemHosts,
		"dnsRespectRules": raw.DNS.RespectRules, "dnsPreferH3": raw.DNS.PreferH3,
		"mtu": raw.Tun.MTU, "sniffer": raw.Sniffer.Enable, "concurrent": raw.TCPConcurrent,
		"address": vpnAddr, "prefix": vpnPrefix, "dns": vpnDNS,
		"address6": vpnAddr6, "prefix6": vpnPrefix6, "dns6": vpnDNS6,
	}
	if routes, err := o.profileRoutes(raw); err != nil {
		return "", err
	} else if o.TunEnabled && routes != nil {
		plan["routes"] = routes
	}
	data, err := json.Marshal(plan)
	return string(data), err
}

// ProfileDefaults is only available in the editor. Read the subscription
// before applying user overrides or Android's runtime IPv6 and listener rules.
// Never include proxies, account information, rule providers or the full YAML.
func ProfileDefaults(text string) (result string, err error) {
	defer func() {
		if recover() != nil {
			result, err = "", errProfile
		}
	}()
	raw, _, err := mergedConfig(text, networkOptions{})
	if err != nil {
		return "", err
	}
	choice := func(value bool) string {
		if value {
			return "on"
		}
		return "off"
	}
	d := raw.DNS
	cache := "lru"
	if d.CacheAlgorithm == "arc" {
		cache = "arc"
	}
	mtu := raw.Tun.MTU
	if mtu == 0 {
		mtu = 1500
	}
	data, err := json.Marshal(map[string]any{
		"enabled": false, "bypassLan": false, "yaml": "", "prependRules": "", "dns": "",
		"mtu": mtu, "ipv6": choice(raw.IPv6), "concurrent": choice(raw.TCPConcurrent),
		"sniffer": choice(raw.Sniffer.Enable), "dnsEnabled": choice(d.Enable), "dnsIpv6": choice(d.IPv6),
		"dnsListen": d.Listen, "dnsMode": d.EnhancedMode.String(), "dnsCacheAlgorithm": cache,
		"dnsUseHosts": choice(d.UseHosts), "dnsUseSystemHosts": choice(d.UseSystemHosts),
		"dnsPreferH3": choice(d.PreferH3), "dnsRespectRules": choice(d.RespectRules),
		"fakeIpFilter": strings.Join(d.FakeIPFilter, "\n"), "fakeIpFilterMode": d.FakeIPFilterMode.String(),
		"defaultNameserver": strings.Join(d.DefaultNameserver, "\n"), "nameserver": strings.Join(d.NameServer, "\n"),
		"fallback": strings.Join(d.Fallback, "\n"), "proxyServerNameserver": strings.Join(d.ProxyServerNameserver, "\n"),
		"directNameserver": strings.Join(d.DirectNameServer, "\n"),
	})
	return string(data), err
}

// Use mapping nodes to preserve ordered DNS policies, aliases in the source,
// and Mihomo's typed YAML decoding. Never serialize a merged subscription.
func mergeMapping(base, patch *yaml.Node) {
	positions := make(map[string]int, len(base.Content)/2)
	for i := 0; i < len(base.Content); i += 2 {
		positions[base.Content[i].Value] = i + 1
	}
	for i := 0; i < len(patch.Content); i += 2 {
		key, value := patch.Content[i], patch.Content[i+1]
		pos, ok := positions[key.Value]
		if !ok {
			base.Content = append(base.Content, key, value)
			continue
		}
		old := base.Content[pos]
		if old.Kind == yaml.AliasNode {
			old = old.Alias
		}
		if old.Kind == yaml.MappingNode && value.Kind == yaml.MappingNode {
			// Do not change other fields sharing a YAML anchor.
			merged := *old
			merged.Content = append([]*yaml.Node(nil), old.Content...)
			mergeMapping(&merged, value)
			base.Content[pos] = &merged
		} else {
			base.Content[pos] = value
		}
	}
}

func (f overrideFields) overlay(root *yaml.Node) error {
	values := map[string]any{}
	put := func(m map[string]any, key, mode string) {
		if mode == "off" || mode == "on" {
			m[key] = mode == "on"
		}
	}
	put(values, "ipv6", f.IPv6)
	put(values, "tcp-concurrent", f.Concurrent)
	if f.MTU > 0 {
		values["tun"] = map[string]int{"mtu": f.MTU}
	}
	if f.Sniffer == "on" || f.Sniffer == "off" {
		values["sniffer"] = map[string]bool{"enable": f.Sniffer == "on"}
	}
	dns := map[string]any{}
	put(dns, "ipv6", f.DNSIPv6)
	if f.DNSMode != "" && f.DNSMode != "profile" {
		dns["enhanced-mode"] = f.DNSMode
	}
	if f.DNS != "" {
		dns["enable"] = true
		dns["nameserver"] = []string{f.DNS}
		dns["fallback"] = []string{}
	}
	put(dns, "enable", f.DNSEnabled)
	put(dns, "use-hosts", f.DNSUseHosts)
	put(dns, "use-system-hosts", f.DNSUseSystemHosts)
	put(dns, "respect-rules", f.DNSRespectRules)
	put(dns, "prefer-h3", f.DNSPreferH3)
	for key, value := range map[string]string{
		"cache-algorithm": f.DNSCacheAlgorithm, "fake-ip-filter-mode": f.FakeIPFilterMode,
	} {
		if value != "" && value != "profile" {
			dns[key] = value
		}
	}
	for key, value := range map[string]string{
		"fake-ip-filter": f.FakeIPFilter, "default-nameserver": f.DefaultNameserver,
		"nameserver": f.Nameserver, "fallback": f.Fallback, "proxy-server-nameserver": f.ProxyServerNameserver,
		"direct-nameserver": f.DirectNameserver,
	} {
		if value == "[]" {
			dns[key] = []string{}
		} else if items := lines(value); len(items) > 0 {
			dns[key] = items
		}
	}
	if len(dns) > 0 {
		values["dns"] = dns
	}
	if len(values) > 0 {
		var node yaml.Node
		if err := node.Encode(values); err != nil {
			return errNetwork
		}
		mergeMapping(root, &node)
	}
	return nil
}

// Only the routing subset may be patched. Reject rather than silently ignore
// a listener, a second TUN or a typo in an advanced override.
func readPatch(text string) (*yaml.Node, error) {
	var doc yaml.Node
	decoder := yaml.NewDecoder(strings.NewReader(text))
	if decoder.Decode(&doc) != nil || len(doc.Content) != 1 || doc.Content[0].Kind != yaml.MappingNode ||
		decoder.Decode(new(yaml.Node)) != io.EOF {
		return nil, errPatch
	}
	root := doc.Content[0]
	for i := 0; i < len(root.Content); i += 2 {
		key, v := root.Content[i].Value, root.Content[i+1]
		switch key {
		case "dns", "tun":
			if v.Kind != yaml.MappingNode {
				return nil, errPatch
			}
			for j := 0; j < len(v.Content); j += 2 {
				field := v.Content[j].Value
				if (key == "tun" && field != "mtu") || field == "listen" || field == "listen-routing-mark" || field == "<<" {
					return nil, errPatch
				}
			}
		case "ipv6", "tcp-concurrent", "sniffer", "hosts", "rules", "sub-rules", "proxies", "proxy-groups", "proxy-providers", "rule-providers":
		default:
			return nil, errPatch
		}
	}
	strict := yaml.NewDecoder(strings.NewReader(text))
	strict.KnownFields(true)
	if strict.Decode(config.DefaultRawConfig()) != nil {
		return nil, errPatch
	}
	return root, nil
}

func mergedConfig(text string, opts networkOptions) (*config.RawConfig, bool, error) {
	data, err := age.DecryptBytes([]byte(text))
	if err != nil {
		return nil, false, errProfile
	}
	var doc yaml.Node
	if yaml.Unmarshal(data, &doc) != nil || len(doc.Content) != 1 || doc.Content[0].Kind != yaml.MappingNode {
		return nil, false, errProfile
	}
	root := doc.Content[0]
	bypass, err := mergeRoutingFields(root, opts.Overrides)
	if err != nil {
		return nil, false, err
	}
	raw := config.DefaultRawConfig()
	// Profiles without a DNS switch keep the VPN's internal resolver.
	// Explicit false leaves DNS selection to Android.
	raw.DNS.Enable = true
	normalizeRealityShortIDs(root)
	if root.Decode(raw) != nil {
		return nil, false, errProfile
	}
	return raw, bypass, nil
}

// MergeProfileOverrides produces a configuration for another platform's
// runtime. The patch rules and typed fields match Android's editor, while
// application-owned listeners and routes are set by each native runtime.
func MergeProfileOverrides(text, settings string) (string, error) {
	var overrides profileOverrides
	if len(settings) > 128<<10 || json.Unmarshal([]byte(settings), &overrides) != nil {
		return "", errPatch
	}
	if !overrides.Enabled {
		return text, nil
	}
	if !overrides.valid() {
		return "", errPatch
	}
	decoder := yaml.NewDecoder(strings.NewReader(text))
	var doc yaml.Node
	if decoder.Decode(&doc) != nil || len(doc.Content) != 1 || doc.Content[0].Kind != yaml.MappingNode ||
		decoder.Decode(new(yaml.Node)) != io.EOF {
		return "", errProfile
	}
	root := doc.Content[0]
	if _, err := mergeRoutingFields(root, overrides); err != nil {
		return "", err
	}
	normalizeRealityShortIDs(root)
	var output strings.Builder
	encoder := yaml.NewEncoder(&output)
	encoder.SetIndent(2)
	if err := encoder.Encode(&doc); err != nil {
		return "", errPatch
	}
	return output.String(), nil
}

func mergeRoutingFields(root *yaml.Node, overrides profileOverrides) (bool, error) {
	bypass := overrides.BypassLAN
	if patch := strings.TrimSpace(overrides.YAML); patch != "" {
		node, err := readPatch(patch)
		if err != nil {
			return false, err
		}
		for index := 0; index < len(node.Content); index += 2 {
			if node.Content[index].Value == "rules" {
				bypass = false
			}
		}
		mergeMapping(root, node)
	}
	if err := overrides.overlay(root); err != nil {
		return false, err
	}
	normalizeRealityShortIDs(root)
	if err := compileRoutes(root, overrides); err != nil {
		return false, err
	}
	if rules := lines(overrides.PrependRules); len(rules) > 0 {
		if err := insertPrependRules(root, rules); err != nil {
			return false, err
		}
		return bypass, NormalizeRouting(root)
	}
	return bypass, nil
}

func insertPrependRules(root *yaml.Node, rules []string) error {
	var prefix yaml.Node
	if err := prefix.Encode(rules); err != nil {
		return errPatch
	}
	for i := 0; i < len(root.Content); i += 2 {
		if root.Content[i].Value != "rules" {
			continue
		}
		base := root.Content[i+1]
		if base.Kind == yaml.AliasNode {
			base = base.Alias
		}
		switch {
		case base.Kind == yaml.SequenceNode:
			prefix.Content = append(prefix.Content, base.Content...)
		case base.Kind == yaml.ScalarNode && base.ShortTag() == "!!null":
		default:
			return errPatch
		}
		root.Content[i+1] = &prefix
		return nil
	}
	root.Content = append(root.Content, &yaml.Node{Kind: yaml.ScalarNode, Value: "rules"}, &prefix)
	return nil
}
