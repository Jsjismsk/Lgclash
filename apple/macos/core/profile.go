package main

import (
	"bytes"
	"compress/gzip"
	"compress/zlib"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"unicode/utf16"
	"unicode/utf8"

	"go.yaml.in/yaml/v3"
)

var errProfile = errors.New("订阅未返回可用的 Clash 配置或节点列表。")

func readSubscription(data []byte) ([]byte, error) {
	var reader io.ReadCloser
	var err error
	switch {
	case len(data) > 1 && data[0] == 0x1f && data[1] == 0x8b:
		reader, err = gzip.NewReader(bytes.NewReader(data))
	case len(data) > 1 && data[0] == 0x78 && binary.BigEndian.Uint16(data[:2])%31 == 0:
		reader, err = zlib.NewReader(bytes.NewReader(data))
	}
	if err != nil {
		return nil, errProfile
	}
	if reader != nil {
		defer reader.Close()
		data, err = io.ReadAll(io.LimitReader(reader, maxProfileSize+1))
		if err != nil || len(data) > maxProfileSize {
			return nil, errors.New("配置大小超过 4 MiB 或压缩数据损坏。")
		}
	}
	if bytes.HasPrefix(data, []byte{0xef, 0xbb, 0xbf}) {
		data = data[3:]
	}
	// Concord's profile decryptor reads ASCII armor. Wrap binary AGE in
	// the same envelope before handing it to the native parser.
	if bytes.HasPrefix(data, []byte("age-encryption.org/v1")) {
		return pem.EncodeToMemory(&pem.Block{Type: "AGE ENCRYPTED FILE", Bytes: data}), nil
	}
	if len(data) > 1 && (bytes.HasPrefix(data, []byte{0xff, 0xfe}) || bytes.HasPrefix(data, []byte{0xfe, 0xff})) {
		order := binary.ByteOrder(binary.BigEndian)
		if data[0] == 0xff {
			order = binary.LittleEndian
		}
		data = data[2:]
		if len(data)%2 != 0 {
			return nil, errProfile
		}
		units := make([]uint16, 0, len(data)/2)
		for offset := 0; offset < len(data); offset += 2 {
			units = append(units, order.Uint16(data[offset:offset+2]))
		}
		data = []byte(string(utf16.Decode(units)))
	}
	if len(bytes.TrimSpace(data)) == 0 || !utf8.Valid(data) {
		return nil, errProfile
	}
	return data, nil
}

func normalize(rpc *concordRPC, input []byte, home, ageKey string) ([]byte, error) {
	data, err := readSubscription(input)
	if err != nil {
		return nil, err
	}
	path, remove, err := fileInHome(home, data)
	if err != nil {
		return nil, err
	}
	defer remove()
	profile := map[string]string{"path": path}

	if bytes.HasPrefix(data, []byte("-----BEGIN AGE ENCRYPTED FILE-----")) {
		if ageKey == "" {
			return nil, errors.New("此订阅需要 AGE 私钥。")
		}
		var result struct {
			Text string `json:"text"`
		}
		if err := rpc.call("config.decrypt", map[string]any{"profile": profile, "key": ageKey}, &result); err != nil {
			return nil, errors.New("无法解密配置，请检查 AGE 私钥。")
		}
		data = []byte(result.Text)
		if err := os.WriteFile(path, data, 0600); err != nil {
			return nil, err
		}
	}

	document, err := parseProfile(data)
	if err != nil {
		var converted struct {
			Proxies []map[string]any `json:"proxies"`
		}
		if err := rpc.call("convert.subscription", map[string]any{"profile": profile}, &converted); err != nil || len(converted.Proxies) == 0 {
			return nil, errProfile
		}
		var root yaml.Node
		if err := root.Encode(map[string]any{"proxies": converted.Proxies}); err != nil {
			return nil, errProfile
		}
		document = &root
	}
	addDefaultRouting(document)
	normalized, err := yaml.Marshal(document)
	if err != nil || len(normalized) > maxProfileSize {
		return nil, errProfile
	}
	prepared, err := prepareProfile(document, 7897, "rule")
	if err != nil {
		return nil, err
	}
	if err := os.WriteFile(path, prepared, 0600); err != nil {
		return nil, err
	}
	var validation struct {
		Issues []jsonIssue `json:"issues"`
	}
	if err := rpc.call("config.validate", map[string]any{"profile": profile}, &validation); err != nil {
		return nil, err
	}
	if len(validation.Issues) != 0 {
		return nil, errors.New("Concord 校验失败，请检查配置的节点、策略组和规则。")
	}
	return normalized, nil
}

type jsonIssue struct {
	Message string `json:"message"`
}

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

// RPC-driven Concord does not read profile.store-selected. The host must
// provide the choices in config.apply, before any listeners start accepting.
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
	// Concord's implicit GLOBAL starts with DIRECT. Follow the Android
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
		"log-level": "info", "geo-auto-update": false,
		"geox-url": map[string]string{"mmdb": "", "geosite": "", "asn": ""},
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
	for _, provider := range []struct{ key, kind string }{
		{"proxy-providers", "proxy"}, {"rule-providers", "rule"},
	} {
		if entry := field(root, provider.key); entry != nil {
			var providers map[string]map[string]any
			if err := entry.Decode(&providers); err != nil {
				return nil, errProfile
			}
			if err := configureProviders(provider.kind, providers, port == 0); err != nil {
				return nil, err
			}
			result[provider.key] = providers
		}
	}
	return yaml.Marshal(result)
}

// Our country-only MMDB has no "private" country. As on Android, ask
// Concord's built-in LAN matcher to handle these rules instead.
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

func configureProviders(kind string, providers map[string]map[string]any, probeOnly bool) error {
	for name, entry := range providers {
		for key := range entry {
			if strings.EqualFold(key, "path") || strings.EqualFold(key, "path-in-bundle") {
				delete(entry, key)
			}
		}
		if probeOnly {
			// Keep the provider name for group and DNS policy references.
			if entry == nil {
				return errProfile
			}
			entry["type"] = "inline"
			for _, key := range []string{"health-check", "url", "header", "format", "interval"} {
				delete(entry, key)
			}
			if entry["payload"] == nil {
				entry["payload"] = []any{}
			}
		}
		if entry["type"] == "inline" {
			continue
		}
		address, _ := entry["url"].(string)
		remote, err := url.Parse(address)
		if entry["type"] != "http" || err != nil || remote.Hostname() == "" ||
			(remote.Scheme != "https" && remote.Scheme != "http") || remote.User != nil {
			return errors.New("提供器需要 HTTP 或 HTTPS 链接，或使用内联数据。")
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
