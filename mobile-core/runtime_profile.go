package mobilecore

import (
	"errors"
	"strings"

	"github.com/metacubex/mihomo/config"
	"github.com/metacubex/mihomo/tunnel"
	"go.yaml.in/yaml/v3"
)

// Capture only the data passed to this session after profile overrides,
// provider sanitization and host policy. Do not marshal the live adapters or
// include controller credentials, paths from the device, or unrelated settings.
func runtimeDocument(raw *config.RawConfig, opts networkOptions) (result string) {
	defer func() {
		if recover() != nil {
			result = ""
		}
	}()
	dns := raw.DNS
	if dns.Enable {
		dns.Listen = opts.listenAddress()
	}
	stack := opts.TunStack
	if stack == "" {
		stack = "gvisor"
	}
	tun := map[string]any{"enable": opts.TunEnabled, "mtu": raw.Tun.MTU, "stack": stack}
	if opts.TunEnabled && dns.Enable && opts.DNSHijack {
		tun["dns-hijack"] = []string{"any:53"}
	}
	port := 0
	if opts.SystemProxy {
		port = opts.ProxyPort
	}
	doc := map[string]any{
		"allow-lan": false, "bind-address": "127.0.0.1", "port": port,
		"ipv6": raw.IPv6, "tcp-concurrent": raw.TCPConcurrent, "unified-delay": raw.UnifiedDelay,
		"tun": tun, "dns": dns, "sniffer": raw.Sniffer, "hosts": raw.Hosts,
		"geodata-mode": raw.GeodataMode, "geo-auto-update": raw.GeoAutoUpdate,
		"log-level": "silent", "find-process-mode": "off", "global-ua": raw.GlobalUA,
		"proxies": raw.Proxy, "proxy-groups": raw.ProxyGroup,
		"proxy-providers": raw.ProxyProvider, "rule-providers": raw.RuleProvider,
		"rules": raw.Rule, "sub-rules": raw.SubRules,
	}
	if opts.TunEnabled {
		if routes, err := opts.profileRoutes(raw); err == nil && len(routes) > 0 {
			tun["route-address"] = routes
		}
	}
	// A presentation error must never prevent a valid tunnel from starting.
	var out strings.Builder
	enc := yaml.NewEncoder(&out)
	enc.SetIndent(2)
	if err := enc.Encode(doc); err != nil || enc.Close() != nil || out.Len() > 16<<20 {
		return ""
	}
	return out.String()
}

// RuntimeProfile is requested explicitly by the local UI. It is never part of
// status polling, logging or backup. Stop drops the active session snapshot.
func RuntimeProfile() (string, error) {
	mu.Lock()
	defer mu.Unlock()
	if active == nil {
		return "", errStopped
	}
	if active.runtimeYAML == "" {
		return "", errors.New("无法读取当前运行配置。")
	}
	return "mode: " + strings.ToLower(tunnel.Mode().String()) + "\n" + active.runtimeYAML, nil
}
