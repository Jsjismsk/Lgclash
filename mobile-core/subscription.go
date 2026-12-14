package mobilecore

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf16"
	"unicode/utf8"

	"github.com/metacubex/mihomo/adapter"
	"github.com/metacubex/mihomo/common/convert"
	"github.com/metacubex/mihomo/tunnel"
	"go.yaml.in/yaml/v3"
)

const maxSubscriptionBytes = 4 << 20
const subscriptionUserAgent = "mihomo/1.19.35"

var (
	errSubscriptionFormat   = errors.New("subscription:format")
	errSubscriptionEmpty    = errors.New("subscription:empty")
	errSubscriptionInvalid  = errors.New("subscription:invalid")
	errSubscriptionTooLarge = errors.New("subscription:too-large")
)

// NormalizeSubscription recognizes supported subscription payloads. A complete
// profile stays in its original form so routing rules, comments and DNS
// policy order are preserved. The caller still runs the regular core validation
// before saving, including the Android network and provider restrictions.
func NormalizeSubscription(body string) (string, error) {
	return NormalizeProfile(body, true)
}

// NormalizeProfile is shared by both native clients. A local profile may be
// deliberately rules-only. A server response must contain actual outbounds.
func NormalizeProfile(body string, downloaded bool) (configuration string, err error) {
	defer func() {
		// Third-party converters can assume required fields on a share URL.
		// No parser text or credentials should cross JNI.
		if recover() != nil {
			configuration, err = "", errSubscriptionInvalid
		}
	}()
	if len(body) > maxSubscriptionBytes {
		return "", errSubscriptionTooLarge
	}
	// Decode at most one outer Base64 envelope. A config or URI has a
	// colon, whereas all four standard and URL-safe alphabets exclude it.
	if !strings.Contains(body, ":") {
		token := strings.Join(strings.Fields(strings.TrimPrefix(body, "\uFEFF")), "")
		if decoded, decodeErr := convert.TryDecodeBase64(token); decodeErr == nil && utf8.Valid(decoded) {
			body = string(decoded)
		}
	}
	return normalizeSubscriptionText(body, downloaded)
}

type subscriptionNodes struct {
	Proxies   []map[string]any          `yaml:"proxies"`
	Providers map[string]map[string]any `yaml:"proxy-providers"`
}

// YAML rejects JSON's escaped UTF-16 pairs. Decode pairs only, without a
// map round trip that could lose duplicate keys, integer precision or order.
var jsonPair = regexp.MustCompile(`\\\\|\\u[dD][89aAbB][a-fA-F0-9]{2}\\u[dD][c-fC-F][a-fA-F0-9]{2}`)

func expandJSONPairs(body string) string {
	if !strings.Contains(body, "\\u") || !json.Valid([]byte(body)) {
		return body
	}
	return jsonPair.ReplaceAllStringFunc(body, func(match string) string {
		if len(match) == 2 {
			return match
		}
		hi, _ := strconv.ParseUint(match[2:6], 16, 16)
		lo, _ := strconv.ParseUint(match[8:], 16, 16)
		return string(utf16.DecodeRune(rune(hi), rune(lo)))
	})
}

func normalizeSubscriptionText(body string, downloaded bool) (string, error) {
	body = strings.TrimPrefix(body, "\uFEFF")
	body = expandJSONPairs(body)
	trimmed := strings.TrimSpace(body)
	if trimmed == "" {
		return "", errSubscriptionEmpty
	}
	if strings.HasPrefix(trimmed, "<") || !utf8.ValidString(body) {
		return "", errSubscriptionFormat
	}

	// Plain share links can contain YAML punctuation in URL fragments.
	// Treat input that begins with a link as a line-based list.
	if isShareLine(firstSubscriptionLine(trimmed)) {
		return normalizeShareLinks(strings.Split(body, "\n"))
	}

	decoder := yaml.NewDecoder(strings.NewReader(body))
	var doc yaml.Node
	if err := decoder.Decode(&doc); err != nil {
		if err == io.EOF {
			return "", errSubscriptionEmpty
		}
		return "", errSubscriptionFormat
	}
	if len(doc.Content) != 1 || decoder.Decode(new(yaml.Node)) != io.EOF {
		return "", errSubscriptionInvalid
	}
	root := doc.Content[0]
	normalizeRealityShortIDs(root)
	switch root.Kind {
	case yaml.MappingNode:
		var shape subscriptionNodes
		if root.Decode(&shape) != nil {
			return "", errSubscriptionInvalid
		}
		if len(shape.Proxies)+len(shape.Providers) == 0 {
			if !downloaded {
				var local struct {
					Rules  []string         `yaml:"rules"`
					Groups []map[string]any `yaml:"proxy-groups"`
				}
				if root.Decode(&local) == nil && len(local.Rules)+len(local.Groups) > 0 {
					return body, nil
				}
			}
			// An empty profile is different from an API's error object.
			for i := 0; i < len(root.Content); i += 2 {
				key := root.Content[i].Value
				if key == "proxies" || key == "proxy-providers" {
					return "", errSubscriptionEmpty
				}
			}
			return "", errSubscriptionFormat
		}
		// Only prune unreferenced nodes in a standalone list. A complete
		// profile must pass validation intact, including group references.
		if len(root.Content) == 2 && root.Content[0].Value == "proxies" {
			return normalizeNodeList(shape.Proxies, body)
		}
		return body, nil
	case yaml.SequenceNode:
		if len(root.Content) == 0 {
			return "", errSubscriptionEmpty
		}
		if root.Content[0].Kind == yaml.ScalarNode {
			var links []string
			if root.Decode(&links) != nil {
				return "", errSubscriptionInvalid
			}
			return normalizeShareLinks(links)
		}
		var proxies []map[string]any
		if root.Decode(&proxies) != nil {
			return "", errSubscriptionInvalid
		}
		return normalizeNodeList(proxies, "")
	default:
		return "", errSubscriptionFormat
	}
}

func firstSubscriptionLine(body string) string {
	for line := range strings.SplitSeq(body, "\n") {
		line = strings.TrimSpace(line)
		if line != "" && !strings.HasPrefix(line, "#") {
			return line
		}
	}
	return ""
}

func isShareLine(line string) bool {
	scheme, _, hasSeparator := strings.Cut(line, "://")
	return hasSeparator && scheme != "" && strings.IndexFunc(scheme, func(r rune) bool {
		return !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' ||
			r == '+' || r == '-' || r == '.')
	}) < 0
}

func shareScheme(link string) string {
	scheme, target, ok := strings.Cut(link, "://")
	if !ok || target == "" {
		return ""
	}
	switch strings.ToLower(scheme) {
	case "ss", "ssr", "vmess", "vless", "trojan", "hysteria", "hysteria2", "hy2", "hysteria2+realm", "hy2+realm",
		"tuic", "socks", "socks5", "socks5h", "http", "https", "anytls", "mierus":
		return strings.ToLower(scheme)
	default:
		return ""
	}
}

func isHTTPProxyLink(link string) bool {
	address, err := url.Parse(link)
	return err == nil && address.Hostname() != "" && address.Port() != "" && address.RawQuery == "" &&
		(address.Path == "" || address.Path == "/")
}

func normalizeShareLinks(lines []string) (string, error) {
	var links strings.Builder
	for _, line := range lines {
		link := strings.TrimSpace(line)
		if link == "" || strings.HasPrefix(link, "#") {
			continue
		}
		if !isShareLine(link) || strings.ContainsAny(link, "\r\n") {
			return "", errSubscriptionFormat
		}
		scheme := shareScheme(link)
		if scheme == "" {
			continue
		}
		if scheme == "http" || scheme == "https" {
			// A subscription URL returned in the body is not a proxy.
			// Accept explicit host:port share links without an API path.
			if !isHTTPProxyLink(link) {
				continue
			}
		}
		links.WriteString(link)
		links.WriteByte('\n')
	}
	if links.Len() == 0 {
		return "", errSubscriptionFormat
	}
	proxies, err := convert.ConvertsV2Ray([]byte(links.String()))
	if err != nil {
		return "", errSubscriptionInvalid
	}

	// Built-in groups and policies keep their original meaning. Auto-name
	// and deduplicate only generated nodes, not existing profile references.
	used := map[string]bool{
		"DIRECT": true, "REJECT": true, "REJECT-DROP": true, "COMPATIBLE": true,
		"PASS": true, "PASS-RULE": true, "GLOBAL": true,
	}
	counters := make(map[string]int)
	usable := proxies[:0]
	for _, proxy := range proxies {
		server, _ := proxy["server"].(string)
		if strings.TrimSpace(server) == "" {
			continue
		}
		name, _ := proxy["name"].(string)
		name = strings.TrimSpace(name)
		if name == "" {
			name = server
		}
		unique := name
		for used[unique] {
			counters[name] = max(2, counters[name]+1)
			unique = name + " (" + strconv.Itoa(counters[name]) + ")"
		}
		used[unique] = true
		proxy["name"] = unique
		if proxy["type"] == "http" && proxy["tls"] == true {
			// Mihomo's HTTP share converter defaults to skipping validation.
			// HTTPS share links carry no option requesting that behavior.
			proxy["skip-cert-verify"] = false
		}
		usable = append(usable, proxy)
	}
	if len(usable) == 0 {
		return "", errSubscriptionInvalid
	}
	return normalizeNodeList(usable, "")
}

func normalizeNodeList(proxies []map[string]any, original string) (string, error) {
	usable := proxies[:0]
	for _, p := range proxies {
		if usableNode(p) {
			usable = append(usable, p)
		}
	}
	if len(usable) == 0 {
		return "", errSubscriptionInvalid
	}
	if len(usable) == len(proxies) && original != "" {
		return original, nil
	}
	return marshalSubscriptionNodes(usable)
}

func usableNode(p map[string]any) (ok bool) {
	defer func() {
		if recover() != nil {
			ok = false
		}
	}()
	name, _ := p["name"].(string)
	if strings.TrimSpace(name) == "" {
		return false
	}
	switch p["type"] {
	case "socks5", "http", "ss", "ssr", "vmess", "vless", "trojan", "tuic", "anytls":
		server, _ := p["server"].(string)
		if strings.TrimSpace(server) == "" {
			return false
		}
		port, err := strconv.ParseUint(fmt.Sprint(p["port"]), 10, 16)
		if err != nil || port == 0 {
			return false
		}
	}
	proxy, err := adapter.ParseProxy(p, adapter.WithTunnelForAPI(tunnel.Tunnel))
	if err != nil {
		return false
	}
	_ = proxy.Close()
	return true
}

func marshalSubscriptionNodes(proxies []map[string]any) (string, error) {
	if len(proxies) == 0 {
		return "", errSubscriptionEmpty
	}
	document, err := yaml.Marshal(struct {
		Proxies []map[string]any `yaml:"proxies"`
	}{Proxies: proxies})
	if err != nil {
		return "", errSubscriptionInvalid
	}
	if len(document) > maxSubscriptionBytes {
		return "", errSubscriptionTooLarge
	}
	return string(document), nil
}
