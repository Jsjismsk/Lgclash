package mobilecore

import (
	"encoding/json"
	"strings"

	"github.com/metacubex/mihomo/adapter/outboundgroup"
	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/tunnel/statistic"
)

type nodeSelection struct {
	Name     string `json:"name,omitempty"`
	Balanced bool   `json:"balanced,omitempty"`
}

// DashboardTarget captures the default route before Mihomo sorts groups by dependency.
// Matching individual requests can still use a different node.
func DashboardTarget(rules []string, groups []map[string]any) string {
	for _, rule := range rules {
		kind, target, ok := strings.Cut(rule, ",")
		kind = strings.ToUpper(strings.TrimSpace(kind))
		if ok && (kind == "MATCH" || kind == "FINAL") {
			name, _, _ := strings.Cut(target, ",")
			if name = strings.TrimSpace(name); name != "" {
				return name
			}
		}
	}
	for _, group := range groups {
		name, _ := group["name"].(string)
		if name != "" && group["hidden"] != true && group["hidden"] != "true" {
			return name
		}
	}
	return "GLOBAL"
}

// ResolveDashboardNode follows only the selected chain, including hidden groups.
// Both Android and the macOS controller use the live in-process Mihomo adapters.
func ResolveDashboardNode(proxies map[string]C.Proxy, name, mode string) nodeSelection {
	switch mode {
	case "global":
		name = "GLOBAL"
	case "direct":
		return nodeSelection{Name: "DIRECT"}
	}
	// A selection can lead to hidden groups and to nodes owned by providers.
	// Bound the walk even if a dynamically loaded provider references itself.
	for depth := 0; name != "" && depth <= len(proxies); depth++ {
		switch name {
		case "COMPATIBLE", "PASS", "PASS-RULE":
			return nodeSelection{}
		}
		proxy := proxies[name]
		if proxy == nil {
			if depth > 0 {
				return nodeSelection{Name: name}
			}
			return nodeSelection{}
		}
		group, ok := proxy.Adapter().(outboundgroup.ProxyGroup)
		if !ok {
			return nodeSelection{Name: name}
		}
		if strings.EqualFold(group.Type().String(), "LoadBalance") {
			return nodeSelection{Balanced: true}
		}
		name = group.Now()
	}
	return nodeSelection{}
}

// DashboardStats uses a single JNI call and a compact JSON object. Background
// usage accounting continues to call Stats without looking up any selections.
func DashboardStats(mode string) string {
	mu.Lock()
	defer mu.Unlock()
	if active == nil {
		return "{}"
	}
	up, down := statistic.DefaultManager.Total()
	data, _ := json.Marshal(struct {
		Up   int64         `json:"upTotal"`
		Down int64         `json:"downTotal"`
		Node nodeSelection `json:"currentNode"`
	}{up, down, ResolveDashboardNode(active.Proxies, active.defaultTarget, mode)})
	return string(data)
}
