// This file is staged beside mobile-core's sources by build-core.sh.
package mobilecore

import (
	"context"
	"encoding/json"
	"errors"
	"maps"
	"slices"
	"strings"
	"time"

	"github.com/metacubex/mihomo/adapter/outboundgroup"
	C "github.com/metacubex/mihomo/constant"
	P "github.com/metacubex/mihomo/constant/provider"
	"github.com/metacubex/mihomo/tunnel"
	"github.com/metacubex/mihomo/tunnel/statistic"
	"go.yaml.in/yaml/v3"
)

const appleNetworkOptions = `{"TunEnabled":true,"DNSHijack":true}`

// The iOS extension is the network provider. Its own outbound connections
// go to the underlying network without Android's per-socket protect call.
type appleProtector struct{}

func (appleProtector) Protect(int64) bool { return true }

// AppleNormalize also accepts rules-only profiles. The shared network parser
// expects a declared outbound, so supply a dedicated direct outbound in that case.
func AppleNormalize(configuration string) (string, error) {
	normalized, err := NormalizeSubscription(configuration)
	if err == nil || (!errors.Is(err, errSubscriptionEmpty) && !errors.Is(err, errSubscriptionFormat)) {
		return normalized, err
	}
	configuration = strings.TrimPrefix(configuration, "\uFEFF")
	var document map[string]any
	if yaml.Unmarshal([]byte(configuration), &document) != nil {
		return "", err
	}
	rules, _ := document["rules"].([]any)
	groups, _ := document["proxy-groups"].([]any)
	if len(rules) == 0 && len(groups) == 0 {
		return "", err
	}
	if proxies, ok := document["proxies"].([]any); document["proxies"] != nil && (!ok || len(proxies) != 0) {
		return "", err
	}
	if providers, ok := document["proxy-providers"].(map[string]any); document["proxy-providers"] != nil && (!ok || len(providers) != 0) {
		return "", err
	}
	name := "Lgclash Direct"
	groupNames := make(map[string]bool, len(groups))
	for _, group := range groups {
		if group, ok := group.(map[string]any); ok {
			if name, ok := group["name"].(string); ok {
				groupNames[name] = true
			}
		}
	}
	for groupNames[name] {
		name += " ·"
	}
	document["proxies"] = []map[string]string{{"name": name, "type": "direct"}}
	data, err := yaml.Marshal(document)
	if err != nil {
		return "", errSubscriptionFormat
	}
	return string(data), nil
}

func AppleNetworkPlan(configuration string) (string, error) {
	return NetworkPlan(configuration, appleNetworkOptions)
}

func AppleStart(configuration, home string, fd int64, mode string) error {
	if err := ConfigureNetwork(appleNetworkOptions); err != nil {
		return err
	}
	return Start(configuration, home, fd, appleProtector{}, mode)
}

func appleJSON(value any) (string, error) {
	data, err := json.Marshal(value)
	if err != nil {
		return "", errors.New("无法读取代理内核状态")
	}
	return string(data), nil
}

func appleProxies() map[string]C.Proxy {
	proxies := maps.Clone(tunnel.Proxies())
	providers := tunnel.Providers()
	for _, name := range slices.Sorted(maps.Keys(providers)) {
		provider := providers[name]
		if provider.VehicleType() == P.Compatible {
			continue
		}
		for _, proxy := range provider.Proxies() {
			if proxies[proxy.Name()] == nil {
				proxies[proxy.Name()] = proxy
			}
		}
	}
	return proxies
}

func AppleCommand(action, first, second string) (string, error) {
	switch action {
	case "proxies":
		return appleJSON(map[string]any{"proxies": appleProxies()})
	case "connections":
		return appleJSON(statistic.DefaultManager.Snapshot())
	case "closeConnection":
		if first == "" {
			statistic.DefaultManager.Range(func(tracker statistic.Tracker) bool {
				_ = tracker.Close()
				return true
			})
		} else if tracker := statistic.DefaultManager.Get(first); tracker != nil {
			_ = tracker.Close()
		}
	case "rules":
		rules := tunnel.Rules()
		result := make([]map[string]any, 0, len(rules))
		for i, rule := range rules {
			result = append(result, map[string]any{
				"index": i, "type": rule.RuleType().String(),
				"payload": rule.Payload(), "proxy": rule.Adapter(), "size": -1,
			})
		}
		return appleJSON(map[string]any{"rules": result})
	case "selectProxy":
		proxy := tunnel.Proxies()[first]
		if proxy == nil {
			return "", errors.New("代理组不存在")
		}
		group, isGroup := proxy.Adapter().(outboundgroup.ProxyGroup)
		selector, selectable := proxy.Adapter().(outboundgroup.SelectAble)
		if !isGroup || group.Hidden() || !selectable || selector.Set(second) != nil {
			return "", errors.New("此策略组无法切换到指定节点")
		}
	case "setMode":
		if err := SetMode(first); err != nil {
			return "", err
		}
	case "testProxy":
		node := appleProxies()[first]
		if node == nil {
			return "", errors.New("节点不存在")
		}
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		delay, err := node.URLTest(ctx, "https://www.gstatic.com/generate_204", nil)
		if err != nil || delay == 0 {
			return "", errors.New("节点测速失败或超时")
		}
		return appleJSON(map[string]any{"delay": delay})
	case "logs":
		var normal, dns requestSnapshot
		_ = json.Unmarshal([]byte(RequestLog("normal", 0)), &normal)
		_ = json.Unmarshal([]byte(RequestLog("dns", 0)), &dns)
		entries := make([]map[string]any, 0, 160)
		for _, snapshot := range []requestSnapshot{normal, dns} {
			if snapshot.Items == nil {
				continue
			}
			for _, item := range (*snapshot.Items)[:min(80, len(*snapshot.Items))] {
				level := "info"
				if item.Status == "failed" || item.Status == "error" || item.Status == "SERVFAIL" {
					level = "warning"
				}
				kind := strings.ToUpper(item.Network)
				if item.QueryType != "" {
					kind = "DNS " + item.QueryType
				}
				entries = append(entries, map[string]any{
					"time":  item.Time,
					"level": level, "message": strings.TrimSpace(kind + " " + item.Host + " " + item.Rule),
				})
			}
		}
		return appleJSON(entries)
	default:
		return "", errors.New("不支持的代理内核操作")
	}
	return "null", nil
}
