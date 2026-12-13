package mobilecore

import (
	"bytes"
	"maps"
	"regexp"
	"slices"

	"github.com/metacubex/mihomo/config"
	"go.yaml.in/yaml/v3"
)

// Only application-owned listeners and the subscribed routing fields are
// serialized. The downloaded document stays unchanged in the profile store.
type concordProfile struct {
	Mode          string                    `yaml:"mode"`
	IPv6          bool                      `yaml:"ipv6"`
	TCPConcurrent bool                      `yaml:"tcp-concurrent"`
	UnifiedDelay  bool                      `yaml:"unified-delay"`
	FindProcess   string                    `yaml:"find-process-mode"`
	LogLevel      string                    `yaml:"log-level"`
	GeoAutoUpdate bool                      `yaml:"geo-auto-update"`
	GeoURLs       concordGeoURLs            `yaml:"geox-url"`
	AllowLAN      bool                      `yaml:"allow-lan"`
	BindAddress   string                    `yaml:"bind-address"`
	MixedPort     int                       `yaml:"mixed-port,omitempty"`
	Proxies       []map[string]any          `yaml:"proxies,omitempty"`
	Groups        []map[string]any          `yaml:"proxy-groups"`
	Providers     map[string]map[string]any `yaml:"proxy-providers,omitempty"`
	RuleProviders map[string]map[string]any `yaml:"rule-providers,omitempty"`
	Rules         []string                  `yaml:"rules"`
	SubRules      map[string][]string       `yaml:"sub-rules,omitempty"`
	Hosts         map[string]any            `yaml:"hosts,omitempty"`
	DNS           config.RawDNS             `yaml:"dns"`
	Sniffer       config.RawSniffer         `yaml:"sniffer"`
	Tun           concordTun                `yaml:"tun"`
	Listeners     []concordListener         `yaml:"listeners,omitempty"`
}

// Empty URLs make an on-demand load fail before opening a socket. Concord
// loads valid local databases first, and Lgclash manages all geo downloads.
type concordGeoURLs struct {
	MMDB    string `yaml:"mmdb"`
	ASN     string `yaml:"asn"`
	GeoSite string `yaml:"geosite"`
}

type concordTun struct {
	Enable    bool     `yaml:"enable"`
	AutoRoute bool     `yaml:"auto-route"`
	DNSHijack []string `yaml:"dns-hijack"`
}

type concordListener struct {
	Name   string              `yaml:"name"`
	Type   string              `yaml:"type"`
	Listen string              `yaml:"listen"`
	Port   int                 `yaml:"port"`
	Proxy  string              `yaml:"proxy"`
	Users  []map[string]string `yaml:"users"`
}

const resourceUsername = "lgclash"

var resourceSecret = regexp.MustCompile(`^[a-f0-9]{32}$`)

// PrepareConcordResourceRoute adds an authenticated, local HTTP CONNECT entry
// point that bypasses profile rules. Call only with PrepareConcordProfile output.
func PrepareConcordResourceRoute(prepared string, port int, nonce, password string) (string, error) {
	if port < 1024 || port > 65535 || !resourceSecret.MatchString(nonce) || !resourceSecret.MatchString(password) {
		return "", errProfile
	}
	var profile concordProfile
	if err := yaml.Unmarshal([]byte(prepared), &profile); err != nil || len(profile.Listeners) != 0 || port == profile.MixedPort {
		return "", errProfile
	}
	selector := "lgclash-resource-" + nonce
	reject := unusedRejectName(profile)
	if reject == "" {
		return "", errProfile
	}
	profile.Groups = append(profile.Groups, map[string]any{
		"name": selector, "type": "select", "hidden": true,
		// A provider refresh can remove the chosen node while CONNECT requests
		// are in flight. Concord selects the first remaining member in that
		// case. Give an untouched built-in reject node that position. An added
		// proxy would also become a member of existing include-all groups.
		"proxies": []string{reject}, "default-selected": reject, "empty-fallback": reject,
		"include-all": true, "disable-udp": true,
		"exclude-type": "Direct|Compatible|Pass|PassRule|Dns|Rematch|Tailscale|GostRelay",
	})
	profile.Listeners = []concordListener{{
		Name: selector, Type: "http", Listen: "127.0.0.1", Port: port, Proxy: selector,
		Users: []map[string]string{{"username": resourceUsername, "password": password}},
	}}
	return encodeConcordProfile(profile)
}

func unusedRejectName(profile concordProfile) string {
	used := make(map[string]bool)
	for _, entries := range [][]map[string]any{profile.Proxies, profile.Groups} {
		for _, entry := range entries {
			if name, ok := entry["name"].(string); ok {
				used[name] = true
			}
		}
	}
	for _, name := range []string{"REJECT", "REJECT-DROP", "REJECT-NO-DROP"} {
		if !used[name] {
			return name
		}
	}
	return ""
}

// PrepareConcordProfile applies the same Android overrides as NetworkPlan.
// It performs no engine calls, storage writes or network requests.
func PrepareConcordProfile(text, options, mode string) (result string, err error) {
	defer func() {
		if recover() != nil {
			result, err = "", errProfile
		}
	}()
	if mode != "rule" && mode != "global" && mode != "direct" {
		return "", errProfile
	}
	opts, err := readOptions(options)
	if err != nil {
		return "", err
	}
	raw, err := effectiveRaw(text, opts)
	if err != nil {
		return "", err
	}
	if err := scopeConcordProviderCaches(raw.ProxyProvider, raw.RuleProvider, options); err != nil {
		return "", err
	}
	// The private address pseudo-country in GeoIP.dat uses Concord's LAN
	// matcher. Country GEOIP and GEOSITE continue to use their own databases.
	useLocalAddressRules(raw.Rule)
	for _, rules := range raw.SubRules {
		useLocalAddressRules(rules)
	}
	profile := concordProfile{
		Mode:          mode,
		IPv6:          raw.IPv6,
		TCPConcurrent: raw.TCPConcurrent,
		UnifiedDelay:  raw.UnifiedDelay,
		FindProcess:   "always",
		LogLevel:      "info",
		BindAddress:   "127.0.0.1",
		Proxies:       raw.Proxy,
		Groups:        concordGroups(raw),
		Providers:     raw.ProxyProvider,
		RuleProviders: raw.RuleProvider,
		Rules:         raw.Rule,
		SubRules:      raw.SubRules,
		Hosts:         raw.Hosts,
		DNS:           raw.DNS,
		Sniffer:       raw.Sniffer,
	}
	if opts.SystemProxy {
		profile.MixedPort = opts.ProxyPort
	}
	// Only the validated, local override can open a standalone DNS listener.
	if raw.DNS.Enable {
		profile.DNS.Listen = opts.listenAddress()
	}
	if opts.TunEnabled && raw.DNS.Enable && opts.DNSHijack {
		profile.Tun.DNSHijack = []string{"any:53"}
	}
	return encodeConcordProfile(profile)
}

func encodeConcordProfile(profile concordProfile) (string, error) {
	var data bytes.Buffer
	encoder := yaml.NewEncoder(&data)
	encoder.SetIndent(2)
	if err := encoder.Encode(profile); err != nil {
		return "", errProfile
	}
	return data.String(), nil
}

func concordGroups(raw *config.RawConfig) []map[string]any {
	groups := raw.ProxyGroup
	members := make([]string, 0, len(groups)+len(raw.Proxy)+2)
	for _, group := range groups {
		name, _ := group["name"].(string)
		if name == "GLOBAL" {
			return groups
		}
		if name != "" {
			members = append(members, name)
		}
	}
	for _, proxy := range raw.Proxy {
		if name, _ := proxy["name"].(string); name != "" {
			members = append(members, name)
		}
	}
	global := map[string]any{
		"name": "GLOBAL", "type": "select", "empty-fallback": "REJECT",
	}
	if len(members) != 0 {
		// Concord's implicit GLOBAL starts with DIRECT. Keep Lgclash's
		// first-group or first-node preference and keep explicit choices.
		global["proxies"] = append(members, "DIRECT", "REJECT")
	}
	if len(raw.ProxyProvider) != 0 {
		global["use"] = slices.Sorted(maps.Keys(raw.ProxyProvider))
	}
	return append(groups, global)
}
