package mobilecore

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"path"
	"slices"
	"strconv"
	"strings"

	"go.yaml.in/yaml/v3"
)

// Both clients persist these edits separately from the subscription. A
// replacement owns its entire source, including headers, so no credential
// is forwarded to a mirror selected by the user.
type ruleSource struct {
	Name, URL, Behavior, Format, Target, Payload string
	Interval                                     int
	NoResolve                                    bool
}

var errRuleSource = errors.New("规则集无效，请检查名称、来源、格式和策略")
var errChain = errors.New("代理链需要 2–8 个不同的配置节点，请检查缺失节点或已有的拨号链")

func routeField(n *yaml.Node, key string) *yaml.Node {
	if n == nil || n.Kind != yaml.MappingNode {
		return nil
	}
	for i := 0; i < len(n.Content); i += 2 {
		if n.Content[i].Value == key {
			return n.Content[i+1]
		}
	}
	return nil
}

func putRoute(n *yaml.Node, key string, value any) error {
	var v yaml.Node
	if err := v.Encode(value); err != nil {
		return errRuleSource
	}
	for i := 0; i < len(n.Content); i += 2 {
		if n.Content[i].Value == key {
			n.Content[i+1] = &v
			return nil
		}
	}
	n.Content = append(n.Content, &yaml.Node{Kind: yaml.ScalarNode, Tag: "!!str", Value: key}, &v)
	return nil
}

func ruleName(s string) bool {
	return s != "" && s == strings.TrimSpace(s) && len(s) <= 512 && !strings.ContainsAny(s, ",\r\n\x00")
}

func sourceURL(address string) (*url.URL, error) {
	u, err := url.Parse(address)
	if len(address) > 4096 || err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Fragment != "" || strings.ContainsAny(address, "\n\r\t ") {
		return nil, errRuleSource
	}
	if port := u.Port(); port != "" {
		if n, e := strconv.ParseUint(port, 10, 16); e != nil || n == 0 {
			return nil, errRuleSource
		}
	}
	return u, nil
}

func (s ruleSource) provider() (map[string]any, error) {
	if !ruleName(s.Name) || s.Target != "" && !ruleName(s.Target) || !slices.Contains([]string{"classical", "domain", "ipcidr"}, s.Behavior) {
		return nil, errRuleSource
	}
	if s.URL == "" {
		payload := lines(s.Payload)
		if len(payload) == 0 || len(payload) > 4096 || len(s.Payload) > 96<<10 || (s.Format != "" && s.Format != "yaml") {
			return nil, errRuleSource
		}
		return map[string]any{"type": "inline", "behavior": s.Behavior, "payload": payload}, nil
	}
	if _, err := sourceURL(s.URL); err != nil || s.Payload != "" || s.Interval < 60 || s.Interval > 2592000 ||
		!slices.Contains([]string{"yaml", "text", "mrs"}, s.Format) || s.Format == "mrs" && s.Behavior == "classical" {
		return nil, errRuleSource
	}
	return map[string]any{"type": "http", "url": s.URL, "behavior": s.Behavior, "format": s.Format, "interval": s.Interval}, nil
}

func simpleSource(address string) (map[string]any, error) {
	u, err := sourceURL(address)
	if err != nil {
		return nil, err
	}
	format, behavior := "yaml", "classical"
	switch strings.ToLower(path.Ext(u.Path)) {
	case ".txt", ".list", ".text":
		format = "text"
	case ".mrs":
		format = "mrs"
		behavior = "domain"
		p := strings.ToLower(u.Path)
		if strings.Contains(p, "geoip") || strings.Contains(p, "ipcidr") || strings.Contains(p, "/ip/") {
			behavior = "ipcidr"
		}
	}
	return map[string]any{"type": "http", "url": address, "behavior": behavior, "format": format, "interval": 86400}, nil
}

// NormalizeRouting is shared by the desktop import and Android runtime.
// Retain standard provider definitions, aliases, and ordered YAML mappings.
func NormalizeRouting(root *yaml.Node) error {
	return compileRoutes(root, profileOverrides{})
}

func compileRoutes(root *yaml.Node, edit profileOverrides) error {
	if len(edit.RuleSources) > 64 {
		return errRuleSource
	}
	var aliases []*yaml.Node
	for i := 0; i < len(root.Content); {
		switch strings.ToLower(root.Content[i].Value) {
		case "rule-set", "rule-sets", "ruleset", "rulesets":
			aliases = append(aliases, root.Content[i+1])
			root.Content = append(root.Content[:i], root.Content[i+2:]...)
		default:
			i += 2
		}
	}
	providers := routeField(root, "rule-providers")
	ensure := func() (*yaml.Node, error) {
		if providers == nil || providers.ShortTag() == "!!null" {
			if err := putRoute(root, "rule-providers", map[string]any{}); err != nil {
				return nil, err
			}
			providers = routeField(root, "rule-providers")
		}
		if providers.Kind == yaml.AliasNode {
			var copied map[string]any
			if providers.Decode(&copied) != nil || putRoute(root, "rule-providers", copied) != nil {
				return nil, errRuleSource
			}
			providers = routeField(root, "rule-providers")
		}
		if providers.Kind != yaml.MappingNode {
			return nil, errRuleSource
		}
		return providers, nil
	}
	add := func(name string, def any) error {
		p, err := ensure()
		if err != nil || !ruleName(name) || routeField(p, name) != nil {
			return errRuleSource
		}
		switch v := def.(type) {
		case string:
			def, err = simpleSource(v)
			if err != nil {
				return err
			}
		case []any:
			def = map[string]any{"type": "inline", "behavior": "classical", "payload": v}
		case map[string]any:
			if v["url"] != nil {
				address, _ := v["url"].(string)
				defaults, e := simpleSource(address)
				if e != nil {
					return e
				}
				for k, x := range defaults {
					if _, ok := v[k]; !ok {
						v[k] = x
					}
				}
			} else if v["payload"] != nil {
				if v["type"] == nil {
					v["type"] = "inline"
				}
				if v["behavior"] == nil {
					v["behavior"] = "classical"
				}
			} else {
				return errRuleSource
			}
		default:
			return errRuleSource
		}
		return putRoute(p, name, def)
	}
	// The compact form used in many routing templates can also be pasted
	// directly into a YAML rules sequence, in the intended match order.
	compact := func(line string) (string, error) {
		key, value, ok := strings.Cut(line, "=")
		if !ok || !strings.EqualFold(strings.TrimSpace(key), "ruleset") {
			return "", errRuleSource
		}
		target, src, ok := strings.Cut(value, ",")
		target = strings.TrimSpace(target)
		src = strings.TrimSpace(src)
		if !ok || !ruleName(target) {
			return "", errRuleSource
		}
		if strings.HasPrefix(src, "[]") {
			plain := strings.TrimPrefix(src, "[]")
			if strings.EqualFold(plain, "FINAL") || strings.EqualFold(plain, "MATCH") {
				return "MATCH," + target, nil
			}
			if !strings.Contains(plain, ",") {
				return "", errRuleSource
			}
			return plain + "," + target, nil
		}
		address, period, hasPeriod := strings.Cut(src, ",")
		address = strings.TrimSpace(address)
		provider, err := simpleSource(address)
		if err != nil {
			return "", err
		}
		if hasPeriod {
			n, e := strconv.Atoi(strings.TrimSpace(period))
			if e != nil || n < 60 || n > 2592000 {
				return "", errRuleSource
			}
			provider["interval"] = n
		}
		name := fmt.Sprintf("lg-%x", sha256.Sum256([]byte(src)))[:19]
		if other := routeField(providers, name); other == nil {
			if err := add(name, provider); err != nil {
				return "", err
			}
		} else if u := routeField(other, "url"); u == nil || u.Value != address {
			return "", errRuleSource
		}
		return "RULE-SET," + name + "," + target, nil
	}
	var front []string
	for _, alias := range aliases {
		if alias.Kind == yaml.SequenceNode {
			for _, entry := range alias.Content {
				if entry.Kind == yaml.ScalarNode {
					line, err := compact(entry.Value)
					if err != nil {
						return err
					}
					front = append(front, line)
					continue
				}
				var rec map[string]any
				if entry.Decode(&rec) != nil {
					return errRuleSource
				}
				name, _ := rec["name"].(string)
				delete(rec, "name")
				if target, exists := rec["target"]; exists {
					policy, _ := target.(string)
					if !ruleName(policy) {
						return errRuleSource
					}
					front = append(front, "RULE-SET,"+name+","+policy)
					delete(rec, "target")
				}
				if err := add(name, rec); err != nil {
					return err
				}
			}
		} else if alias.Kind == yaml.MappingNode {
			for i := 0; i < len(alias.Content); i += 2 {
				var def any
				if alias.Content[i+1].Decode(&def) != nil || add(alias.Content[i].Value, def) != nil {
					return errRuleSource
				}
			}
		} else {
			return errRuleSource
		}
	}
	normalize := func(sequence *yaml.Node) error {
		if sequence == nil || sequence.Kind != yaml.SequenceNode {
			return nil
		}
		for _, item := range sequence.Content {
			if item.Kind != yaml.ScalarNode {
				continue
			}
			if key, _, ok := strings.Cut(item.Value, "="); ok && strings.EqualFold(strings.TrimSpace(key), "ruleset") {
				value, err := compact(item.Value)
				if err != nil {
					return err
				}
				item.Value = value
				continue
			}
			parts := strings.Split(item.Value, ",")
			kind := strings.ToUpper(strings.TrimSpace(parts[0]))
			if kind != "RULESET" && kind != "RULE-SET" {
				continue
			}
			if len(parts) < 3 || !ruleName(strings.TrimSpace(parts[1])) {
				return errRuleSource
			}
			parts[0] = "RULE-SET"
			parts[1] = strings.TrimSpace(parts[1])
			if strings.HasPrefix(parts[1], "https://") {
				url := parts[1]
				name := fmt.Sprintf("lg-%x", sha256.Sum256([]byte(url)))[:19]
				if other := routeField(providers, name); other == nil {
					if err := add(name, url); err != nil {
						return err
					}
				} else if u := routeField(other, "url"); u == nil || u.Value != url {
					return errRuleSource
				}
				parts[1] = name
			}
			item.Value = strings.Join(parts, ",")
		}
		return nil
	}
	if err := normalize(routeField(root, "rules")); err != nil {
		return err
	}
	if sub := routeField(root, "sub-rules"); sub != nil && sub.Kind == yaml.MappingNode {
		for i := 1; i < len(sub.Content); i += 2 {
			if err := normalize(sub.Content[i]); err != nil {
				return err
			}
		}
	}
	seen := map[string]bool{}
	for _, edit := range edit.RuleSources {
		p, err := ensure()
		if err != nil || seen[edit.Name] || edit.Target == "" && routeField(p, edit.Name) == nil {
			return errRuleSource
		}
		seen[edit.Name] = true
		v, err := edit.provider()
		if err != nil || putRoute(p, edit.Name, v) != nil {
			return errRuleSource
		}
		if edit.Target != "" {
			rule := "RULE-SET," + edit.Name + "," + edit.Target
			if edit.NoResolve {
				rule += ",no-resolve"
			}
			front = append(front, rule)
		}
	}
	if len(front) > 0 {
		if original := routeField(root, "rules"); original == nil || original.ShortTag() == "!!null" || len(original.Content) == 0 && original.Kind == yaml.SequenceNode {
			front = append(front, "MATCH,GLOBAL")
		}
		if err := insertPrependRules(root, front); err != nil {
			return err
		}
	}
	return applyChain(root, edit.Chain)
}

func chainCandidate(p map[string]any) bool {
	kind, _ := p["type"].(string)
	switch strings.ToLower(kind) {
	case "", "direct", "reject", "reject-drop", "pass", "pass-rule", "dns", "compatible", "rematch":
		return false
	}
	existing, _ := p["dialer-proxy"].(string)
	return existing == ""
}

func applyChain(root *yaml.Node, hops []string) error {
	if len(hops) == 0 {
		return nil
	}
	if len(hops) < 2 || len(hops) > 8 {
		return errChain
	}
	var nodes []map[string]any
	proxies := routeField(root, "proxies")
	if proxies == nil || proxies.Decode(&nodes) != nil {
		return errChain
	}
	seen := map[string]bool{}
	for i, name := range hops {
		if name == "" || seen[name] {
			return errChain
		}
		seen[name] = true
		idx := slices.IndexFunc(nodes, func(n map[string]any) bool { return n["name"] == name })
		if idx < 0 || !chainCandidate(nodes[idx]) {
			return errChain
		}
		if i > 0 {
			nodes[idx]["dialer-proxy"] = hops[i-1]
		}
	}
	// Decode only proxies. This also detaches YAML anchors so editors cannot
	// change another node that shares the same defaults by reference.
	return putRoute(root, "proxies", nodes)
}

// RouteCatalog returns names only. Keep this separate from DNS defaults
// and never return server addresses, provider URLs, headers or credentials.
func RouteCatalog(text string) (result string, err error) {
	defer func() {
		if recover() != nil {
			result, err = "", errProfile
		}
	}()
	raw, _, err := mergedConfig(text, networkOptions{})
	if err != nil {
		return "", err
	}
	body, err := json.Marshal(routingCatalog(raw.Proxy, raw.ProxyGroup, raw.RuleProvider))
	return string(body), err
}

func routingCatalog(nodes, groups []map[string]any, providers map[string]map[string]any) map[string]any {
	names := []string{}
	targets := []string{"DIRECT", "REJECT"}
	for _, g := range groups {
		if n, _ := g["name"].(string); n != "" {
			targets = append(targets, n)
		}
	}
	for _, p := range nodes {
		if n, _ := p["name"].(string); n != "" && chainCandidate(p) {
			names = append(names, n)
		}
	}
	return map[string]any{"nodes": names, "targets": targets, "sources": sortedSourceNames(providers)}
}

func sortedSourceNames(providers map[string]map[string]any) []string {
	out := make([]string, 0, len(providers))
	for name := range providers {
		out = append(out, name)
	}
	slices.Sort(out)
	return out
}
