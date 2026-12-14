package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"

	"go.yaml.in/yaml/v3"
	mobilecore "liquidglassproxy/mobilecore"
)

var errProfile = errors.New("订阅未返回可用的 Clash 配置或节点列表。")

type profileRoutes struct {
	Proxies   []map[string]any          `yaml:"proxies"`
	Providers map[string]map[string]any `yaml:"proxy-providers"`
	Groups    []map[string]any          `yaml:"proxy-groups"`
	Rules     []string                  `yaml:"rules"`
}

func parseProfile(data []byte) (*yaml.Node, error) {
	var document yaml.Node
	decoder := yaml.NewDecoder(bytes.NewReader(data))
	if err := decoder.Decode(&document); err != nil || len(document.Content) != 1 ||
		decoder.Decode(new(yaml.Node)) != io.EOF {
		return nil, errProfile
	}
	root := document.Content[0]
	if root.Kind == yaml.SequenceNode && len(root.Content) > 0 && root.Content[0].Kind == yaml.MappingNode {
		root = &yaml.Node{Kind: yaml.MappingNode, Tag: "!!map", Content: []*yaml.Node{
			{Kind: yaml.ScalarNode, Tag: "!!str", Value: "proxies"}, root,
		}}
	}
	if root.Kind != yaml.MappingNode {
		return nil, errProfile
	}
	restoreShortIDs(root)
	var shape profileRoutes
	if root.Decode(&shape) != nil || len(shape.Proxies)+len(shape.Providers)+len(shape.Groups)+len(shape.Rules) == 0 {
		return nil, errProfile
	}
	return root, nil
}

func restoreShortIDs(node *yaml.Node) {
	if node.Kind == yaml.MappingNode {
		if options := field(node, "reality-opts"); options != nil {
			if options.Kind == yaml.AliasNode {
				options = options.Alias
			}
			if shortID := field(options, "short-id"); shortID != nil && shortID.Kind == yaml.ScalarNode &&
				(shortID.Tag == "!!int" || shortID.Tag == "!!float") {
				shortID.Tag = "!!str"
			}
		}
	}
	for _, child := range node.Content {
		restoreShortIDs(child)
	}
}

func field(node *yaml.Node, key string) *yaml.Node {
	if node != nil && node.Kind == yaml.MappingNode {
		for i := 0; i < len(node.Content); i += 2 {
			if node.Content[i].Value == key {
				return node.Content[i+1]
			}
		}
	}
	return nil
}

func addDefaultRouting(root *yaml.Node) {
	var routes profileRoutes
	if root.Decode(&routes) != nil || len(routes.Rules) > 0 {
		return
	}
	if len(routes.Groups) > 0 {
		setField(root, "rules", []string{"MATCH,GLOBAL"})
		return
	}
	names := []string{}
	for _, proxy := range routes.Proxies {
		if name, ok := proxy["name"].(string); ok && name != "" {
			names = append(names, name)
		}
	}
	group := "PROXY"
	for count := 2; slices.Contains(names, group); count++ {
		group = fmt.Sprintf("PROXY %d", count)
	}
	selector := map[string]any{"name": group, "type": "select", "empty-fallback": "REJECT"}
	if len(names) > 0 {
		selector["proxies"] = names
	}
	if len(routes.Providers) > 0 {
		selector["use"] = slices.Sorted(maps.Keys(routes.Providers))
	}
	setField(root, "proxy-groups", []any{selector})
	setField(root, "rules", []string{"MATCH," + group})
}

func readSelections(path string) map[string]string {
	f, err := os.Open(path)
	if err != nil {
		return make(map[string]string)
	}
	defer f.Close()
	var saved map[string]string
	if json.NewDecoder(io.LimitReader(f, maxProfileSize)).Decode(&saved) != nil || saved == nil {
		return make(map[string]string)
	}
	return saved
}

// Keep picks scoped to the active profile instead of sharing a global cache.
type routePlan struct {
	picks      map[string]string
	autoGroup  string
	candidates []string
}

func planRoutes(root *yaml.Node, path string) routePlan {
	picks := readSelections(path)
	plan := routePlan{picks: picks}
	var routes profileRoutes
	if root.Decode(&routes) != nil {
		return plan
	}
	// Mihomo's implicit GLOBAL starts with DIRECT. Follow the Android
	// default of the first group, then the first node, for a new profile.
	var preferred string
	var nodes []string
	known := map[string]bool{"DIRECT": true, "REJECT": true}
	for _, group := range routes.Groups {
		name, _ := group["name"].(string)
		known[name] = true
		if preferred == "" {
			preferred = name
		}
	}
	for _, proxy := range routes.Proxies {
		name, _ := proxy["name"].(string)
		known[name] = true
		switch proxy["type"] {
		case "direct", "reject", "pass", "dns":
			continue
		}
		if name != "" {
			nodes = append(nodes, name)
		}
	}
	if preferred == "" && len(nodes) > 0 {
		preferred = nodes[0]
	}
	if !known["GLOBAL"] && preferred != "" && !known[picks["GLOBAL"]] {
		picks["GLOBAL"] = preferred
	}

	if name := routes.allNodesSelector(); name != "" && len(nodes) > 0 && !known[picks[name]] {
		picks[name] = nodes[0]
		if len(nodes) > 1 {
			plan.autoGroup = name
			plan.candidates = nodes[:min(len(nodes), 3)]
		}
	}
	return plan
}

// Some subscriptions list only DIRECT and append all real nodes using
// include-all. Only seed an unfiltered, sole selector for the catch-all rule.
// Respect explicit defaults, mixed member lists and user-selected DIRECT.
func (r profileRoutes) allNodesSelector() string {
	if len(r.Groups) != 1 || len(r.Rules) == 0 || len(r.Providers) != 0 {
		return ""
	}
	group := r.Groups[0]
	name, _ := group["name"].(string)
	if name == "GLOBAL" || group["type"] != "select" || group["default-selected"] != nil ||
		group["include-all"] != true && group["include-all-proxies"] != true ||
		group["filter"] != nil || group["exclude-filter"] != nil || group["exclude-type"] != nil {
		return ""
	}
	members, _ := group["proxies"].([]any)
	if len(members) != 1 || members[0] != "DIRECT" {
		return ""
	}
	kind, target, _ := strings.Cut(r.Rules[len(r.Rules)-1], ",")
	target = strings.TrimSpace(target)
	if strings.EqualFold(strings.TrimSpace(kind), "MATCH") && (target == name || target == "GLOBAL") {
		return name
	}
	return ""
}

func setField(root *yaml.Node, key string, value any) {
	var node yaml.Node
	if err := node.Encode(value); err != nil {
		return
	}
	if previous := field(root, key); previous != nil {
		*previous = node
		return
	}
	root.Content = append(root.Content, &yaml.Node{Kind: yaml.ScalarNode, Tag: "!!str", Value: key}, &node)
}

func prepareProfile(root *yaml.Node, port int, mode string) ([]byte, error) {
	source := make(map[string]any)
	if err := root.Decode(&source); err != nil {
		return nil, errProfile
	}
	// A subscription describes routes and outbounds. The host owns the
	// listeners, controller, capture policy, geodata and private cache paths.
	result := map[string]any{
		"mode": mode, "mixed-port": port, "bind-address": "127.0.0.1", "allow-lan": false,
		"log-level": "silent", "geo-auto-update": false, "global-ua": "mihomo/1.19.35",
		"profile":  map[string]bool{"store-selected": false},
		"geox-url": map[string]string{"mmdb": "", "geosite": "", "geoip": "", "asn": ""},
	}
	for _, key := range []string{
		"proxies", "proxy-groups", "rules", "sub-rules", "hosts", "sniffer", "ipv6",
		"dns", "tcp-concurrent", "unified-delay",
	} {
		if value, ok := source[key]; ok {
			result[key] = value
		}
	}
	if dns, ok := result["dns"].(map[string]any); ok {
		delete(dns, "listen")
		delete(dns, "listen-routing-mark")
		// Name-server policy order is significant when domain patterns overlap.
		for _, key := range []string{"nameserver-policy", "proxy-server-nameserver-policy"} {
			if policy := field(field(root, "dns"), key); policy != nil && policy.Kind == yaml.MappingNode && !containsAlias(policy) {
				dns[key] = policy
			}
		}
	}
	// Port zero is reserved for offline delay tests. Keep named groups and
	// inline nodes, but don't download remote subscriptions or routing data.
	if port == 0 {
		for _, key := range []string{"mixed-port", "rules", "sub-rules", "sniffer"} {
			delete(result, key)
		}
	}
	useLocalAddressRules(result["rules"])
	if subRules, ok := result["sub-rules"].(map[string]any); ok {
		for _, rules := range subRules {
			useLocalAddressRules(rules)
		}
	}
	// Decode through the root for YAML merges, retaining provider names
	// such as "1" as strings even when their keys aren't quoted.
	var providers struct {
		Proxy map[string]map[string]any `yaml:"proxy-providers"`
		Rule  map[string]map[string]any `yaml:"rule-providers"`
	}
	if source["proxy-providers"] != nil || source["rule-providers"] != nil {
		if err := root.Decode(&providers); err != nil {
			return nil, errProfile
		}
	}
	if port != 0 && len(providers.Proxy) > 0 {
		var routes profileRoutes
		if err := root.Decode(&routes); err != nil {
			return nil, errProfile
		}
		mobilecore.BootstrapProviders(routes.Proxies, routes.Groups, routes.Rules, providers.Proxy)
	}
	for _, provider := range []struct {
		kind    string
		entries map[string]map[string]any
	}{
		{"proxy", providers.Proxy}, {"rule", providers.Rule},
	} {
		if provider.entries != nil {
			if err := configureProviders(provider.kind, provider.entries, port == 0); err != nil {
				return nil, err
			}
			result[provider.kind+"-providers"] = provider.entries
		}
	}
	if port == 0 {
		// An empty inline proxy provider is invalid in Mihomo. Drop remote
		// references and make remote-only groups fail closed during offline tests.
		groups, _ := result["proxy-groups"].([]any)
		for _, item := range groups {
			group, _ := item.(map[string]any)
			if group == nil {
				continue
			}
			use, _ := group["use"].([]any)
			use = slices.DeleteFunc(use, func(name any) bool { return providers.Proxy[fmt.Sprint(name)] == nil })
			if len(use) > 0 {
				group["use"] = use
			} else {
				delete(group, "use")
				explicit, _ := group["proxies"].([]any)
				if len(explicit) == 0 && group["include-all"] != true && group["include-all-proxies"] != true && !(group["include-all-providers"] == true && len(providers.Proxy) > 0) {
					group["proxies"] = []string{"REJECT"}
				}
			}
			// Don't let a one-off delay request start background health checks.
			switch group["type"] {
			case "url-test", "fallback", "load-balance":
				group["type"] = "select"
			}
		}
	}
	return yaml.Marshal(result)
}

// Our country-only MMDB has no "private" country. As on Android, ask
// Mihomo's built-in LAN matcher to handle these rules instead.
func useLocalAddressRules(value any) {
	rules, _ := value.([]any)
	for i, raw := range rules {
		rule, _ := raw.(string)
		parts := strings.SplitN(rule, ",", 3)
		if len(parts) == 3 && strings.EqualFold(strings.TrimSpace(parts[1]), "private") {
			switch strings.ToUpper(strings.TrimSpace(parts[0])) {
			case "GEOIP", "SRC-GEOIP":
				rules[i] = parts[0] + ",LAN," + parts[2]
			}
		}
	}
}

func containsAlias(n *yaml.Node) bool {
	if n.Kind == yaml.AliasNode {
		return true
	}
	for _, child := range n.Content {
		if containsAlias(child) {
			return true
		}
	}
	return false
}

func configureProviders(kind string, providers map[string]map[string]any, probeOnly bool) error {
	for name, entry := range providers {
		for key := range entry {
			if strings.EqualFold(key, "path") || strings.EqualFold(key, "path-in-bundle") {
				delete(entry, key)
			}
		}
		if probeOnly {
			if entry["type"] != "inline" {
				delete(providers, name)
				continue
			}
			for _, key := range []string{"health-check", "url", "header", "format", "interval"} {
				delete(entry, key)
			}
			if entry["payload"] == nil {
				entry["payload"] = []any{}
			}
		}
		if entry["type"] == "inline" {
			if !probeOnly && kind == "proxy" {
				payload, _ := entry["payload"].([]any)
				if len(payload) == 0 {
					return errProfile
				}
			}
			continue
		}
		address, _ := entry["url"].(string)
		remote, err := url.Parse(address)
		if entry["type"] != "http" || err != nil || remote.Hostname() == "" ||
			(remote.Scheme != "https" && remote.Scheme != "http") || remote.User != nil {
			return errors.New("提供器需要 HTTP 或 HTTPS 链接，或使用内联数据。")
		}
		if port := remote.Port(); port != "" {
			if number, err := strconv.ParseUint(port, 10, 16); err != nil || number == 0 {
				return errors.New("提供器需要 HTTP 或 HTTPS 链接，或使用内联数据。")
			}
		}
		identity, err := yaml.Marshal(map[string]any{"name": name, "config": entry})
		if err != nil {
			return errors.New("无法读取代理或规则提供器。")
		}
		digest := sha256.Sum256(identity)
		entry["path"] = filepath.Join("providers", fmt.Sprintf("%s-%x", kind, digest))
		entry["size-limit"] = 16 << 20
	}
	return nil
}

func fileInHome(home string, payload []byte) (string, func(), error) {
	file, err := os.CreateTemp(home, ".profile-*.yaml")
	if err != nil {
		return "", nil, err
	}
	remove := func() { _ = os.Remove(file.Name()) }
	_, writeErr := file.Write(payload)
	if err := errors.Join(writeErr, file.Close()); err != nil {
		remove()
		return "", nil, err
	}
	return file.Name(), remove, nil
}
