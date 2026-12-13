package mobilecore

import (
	"errors"
	"io"
	"net/url"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/metacubex/mihomo/common/convert"
	"go.yaml.in/yaml/v3"
)

const maxSubscriptionBytes = 4 << 20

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
func NormalizeSubscription(body string) (configuration string, err error) {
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
	configuration, err = normalizeSubscriptionText(body)
	if !errors.Is(err, errSubscriptionFormat) {
		return configuration, err
	}

	encoded := strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) {
			return -1
		}
		return r
	}, strings.TrimPrefix(body, "\uFEFF"))
	decoded, decodeErr := convert.TryDecodeBase64(encoded)
	if decodeErr != nil || !utf8.Valid(decoded) {
		return "", errSubscriptionFormat
	}
	return normalizeSubscriptionText(string(decoded))
}

type subscriptionNodes struct {
	Proxies   []map[string]any          `yaml:"proxies"`
	Providers map[string]map[string]any `yaml:"proxy-providers"`
}

func normalizeSubscriptionText(body string) (string, error) {
	body = strings.TrimPrefix(body, "\uFEFF")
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
			// An empty profile is different from an API's error object.
			for i := 0; i < len(root.Content); i += 2 {
				key := root.Content[i].Value
				if key == "proxies" || key == "proxy-providers" {
					return "", errSubscriptionEmpty
				}
			}
			return "", errSubscriptionFormat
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
		for _, proxy := range proxies {
			name, _ := proxy["name"].(string)
			kind, _ := proxy["type"].(string)
			if strings.TrimSpace(name) == "" || strings.TrimSpace(kind) == "" {
				return "", errSubscriptionInvalid
			}
		}
		return marshalSubscriptionNodes(proxies)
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
	return marshalSubscriptionNodes(usable)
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
