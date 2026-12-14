package main

import (
	"bytes"
	"compress/gzip"
	"compress/zlib"
	"encoding/binary"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode/utf16"
	"unicode/utf8"

	"github.com/metacubex/mihomo/common/convert"
	"go.yaml.in/yaml/v3"
	"golang.org/x/text/encoding/ianaindex"
)

type importOptions struct {
	ageKey, charset string
	subscription    bool
}

var errValidation = errors.New("Concord 校验失败，请检查配置的节点、策略组和规则。")

func readSubscription(data []byte, charset string) ([]byte, error) {
	if len(data) > maxProfileSize {
		return nil, errors.New("配置大小超过 4 MiB。")
	}
	var reader io.ReadCloser
	var err error
	switch {
	case bytes.HasPrefix(data, []byte{0x1f, 0x8b}):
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
	// A BOM takes precedence over HTTP metadata. Some panels label UTF-8
	// exports incorrectly, so use the declared charset only when necessary.
	hasUTF16BOM := false
	switch {
	case bytes.HasPrefix(data, []byte{0xef, 0xbb, 0xbf}):
		data, charset = data[3:], ""
	case bytes.HasPrefix(data, []byte{0xff, 0xfe}):
		data, charset, hasUTF16BOM = data[2:], "UTF-16LE", true
	case bytes.HasPrefix(data, []byte{0xfe, 0xff}):
		data, charset, hasUTF16BOM = data[2:], "UTF-16BE", true
	}
	// Concord's decryptor reads ASCII armor. Wrap binary AGE in the same
	// envelope before passing it to the native parser.
	if bytes.HasPrefix(data, []byte("age-encryption.org/v1")) {
		return pem.EncodeToMemory(&pem.Block{Type: "AGE ENCRYPTED FILE", Bytes: data}), nil
	}
	if charset != "" && (hasUTF16BOM || !utf8.Valid(data) || bytes.IndexByte(data, 0) >= 0) {
		encoding, err := ianaindex.MIME.Encoding(charset)
		if err != nil || encoding == nil {
			return nil, errProfile
		}
		data, err = encoding.NewDecoder().Bytes(data)
		if err != nil || bytes.ContainsRune(data, utf8.RuneError) {
			return nil, errProfile
		}
	}
	if len(bytes.TrimSpace(data)) == 0 || len(data) > maxProfileSize || !utf8.Valid(data) {
		return nil, errProfile
	}
	return data, nil
}

func normalize(rpc *concordRPC, input []byte, home string, options importOptions) ([]byte, error) {
	data, err := readSubscription(input, options.charset)
	if err != nil {
		return nil, err
	}
	path, remove, err := fileInHome(home, nil)
	if err != nil {
		return nil, err
	}
	defer remove()
	profile := map[string]string{"path": path}

	if trimmed := bytes.TrimSpace(data); bytes.HasPrefix(trimmed, []byte("-----BEGIN AGE ENCRYPTED FILE-----")) {
		key := strings.TrimSpace(options.ageKey)
		if key == "" {
			return nil, errors.New("此订阅需要 AGE 私钥。")
		}
		if err := os.WriteFile(path, trimmed, 0600); err != nil {
			return nil, err
		}
		var result struct {
			Text string `json:"text"`
		}
		if err := rpc.call("config.decrypt", map[string]any{"profile": profile, "key": key}, &result); err != nil {
			return nil, errors.New("无法解密配置，请检查 AGE 私钥。")
		}
		data = []byte(result.Text)
	}

	// Like Android, decode one optional Base64 layer before deciding whether
	// the payload contains a full profile, a node array or share links.
	if !bytes.ContainsRune(data, ':') {
		token := strings.Join(strings.Fields(strings.TrimPrefix(string(data), "\uFEFF")), "")
		if decoded, err := convert.TryDecodeBase64(token); err == nil && utf8.Valid(decoded) {
			data = decoded
		}
	}
	data = unescapeJSONPairs(data)
	document, err := parseProfile(data)
	if err != nil {
		document, err = convertLinks(rpc, data, path)
		if err != nil {
			return nil, err
		}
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
	if err := validateSubscription(rpc, profile, options.subscription); err != nil {
		return nil, err
	}
	return normalized, nil
}

// go-yaml rejects JSON's UTF-16 surrogate pairs (e.g. escaped flag emoji).
// Expand just those pairs, preserving doubled backslashes, duplicate keys
// for YAML validation, large numbers and ordered resolver mappings.
var jsonPair = regexp.MustCompile(`\\\\|\\u[dD][89aAbB][a-fA-F0-9]{2}\\u[dD][c-fC-F][a-fA-F0-9]{2}`)

func unescapeJSONPairs(data []byte) []byte {
	if !bytes.Contains(data, []byte("\\u")) || !json.Valid(data) {
		return data
	}
	return jsonPair.ReplaceAllFunc(data, func(match []byte) []byte {
		if len(match) == 2 {
			return match
		}
		hi, _ := strconv.ParseUint(string(match[2:6]), 16, 16)
		lo, _ := strconv.ParseUint(string(match[8:]), 16, 16)
		return utf8.AppendRune(nil, utf16.DecodeRune(rune(hi), rune(lo)))
	})
}

var shareScheme = regexp.MustCompile("^[a-zA-Z][a-zA-Z0-9+.-]*://")

// Feed Concord only a list of actual share links. An error page, a second
// YAML document or an API URL must never replace a working subscription.
func convertLinks(rpc *concordRPC, data []byte, path string) (*yaml.Node, error) {
	body := strings.TrimSpace(strings.TrimPrefix(string(data), "\uFEFF"))
	if strings.HasPrefix(body, "<") {
		return nil, errProfile
	}
	var lines []string
	decoder := yaml.NewDecoder(strings.NewReader(body))
	if decoder.Decode(&lines) == nil {
		if decoder.Decode(new(yaml.Node)) != io.EOF {
			return nil, errProfile
		}
	} else {
		lines = strings.Split(body, "\n")
	}
	var links strings.Builder
	for _, line := range lines {
		link := strings.TrimSpace(line)
		if link == "" || strings.HasPrefix(link, "#") {
			continue
		}
		if !shareScheme.MatchString(link) || strings.ContainsAny(link, "\r\n") {
			return nil, errProfile
		}
		scheme, _, _ := strings.Cut(link, "://")
		if strings.EqualFold(scheme, "http") || strings.EqualFold(scheme, "https") {
			address, err := url.Parse(link)
			if err != nil || address.Hostname() == "" || address.Port() == "" || address.RawQuery != "" ||
				(address.Path != "" && address.Path != "/") {
				continue
			}
		}
		links.WriteString(link)
		links.WriteByte('\n')
	}
	if links.Len() == 0 {
		return nil, errProfile
	}
	if err := os.WriteFile(path, []byte(links.String()), 0600); err != nil {
		return nil, err
	}
	var converted struct{ Proxies []map[string]any }
	request := map[string]any{"profile": map[string]string{"path": path}}
	if err := rpc.call("convert.subscription", request, &converted); err != nil || len(converted.Proxies) == 0 {
		return nil, errProfile
	}
	// Generated names must not shadow built-ins or another generated node.
	used := map[string]bool{"DIRECT": true, "REJECT": true, "REJECT-DROP": true, "COMPATIBLE": true,
		"PASS": true, "PASS-RULE": true, "GLOBAL": true}
	for _, proxy := range converted.Proxies {
		name, _ := proxy["name"].(string)
		name = strings.TrimSpace(name)
		if name == "" {
			name, _ = proxy["server"].(string)
		}
		unique := name
		for n := 2; used[unique]; n++ {
			unique = fmt.Sprintf("%s (%d)", name, n)
		}
		used[unique], proxy["name"] = true, unique
		if proxy["type"] == "http" && proxy["tls"] == true {
			proxy["skip-cert-verify"] = false
		}
	}
	var root yaml.Node
	if err := root.Encode(map[string]any{"proxies": converted.Proxies}); err != nil {
		return nil, errProfile
	}
	return &root, nil
}

// config.validate allows quarantined nodes. As on Android, check the
// outbounds separately and keep mixed subscriptions with a usable node.
func validateSubscription(rpc *concordRPC, profile map[string]string, downloaded bool) error {
	request := map[string]any{"profile": profile}
	var validation struct{ Issues []json.RawMessage }
	if err := rpc.call("config.validate", request, &validation); err != nil || len(validation.Issues) != 0 {
		return errValidation
	}
	var loaded struct {
		Config struct {
			Proxies   []map[string]any
			Providers map[string]struct {
				Type    string
				Payload []map[string]any
			} `json:"proxy-providers"`
		}
	}
	if err := rpc.call("config.read", request, &loaded); err != nil {
		return errValidation
	}
	nodes := loaded.Config.Proxies
	for _, provider := range loaded.Config.Providers {
		if provider.Type == "http" {
			// Remote members are not available before the core downloads them.
			return nil
		}
		nodes = append(nodes, provider.Payload...)
	}
	if len(nodes) == 0 {
		// Keep local rules-only profiles, but never replace a subscription
		// with an empty node list and a placeholder MATCH,DIRECT rule.
		if downloaded || len(loaded.Config.Providers) != 0 {
			return errProfile
		}
		return nil
	}
	// Concord accepts port zero on these fixed-port protocols, but no
	// connection can be established. Other transports may use port ranges.
	nodes = slices.DeleteFunc(nodes, func(node map[string]any) bool {
		switch node["type"] {
		case "socks5", "http", "naive":
			return node["port"] == float64(0) || node["port"] == "0"
		}
		return false
	})
	if len(nodes) == 0 {
		return errValidation
	}
	if err := rpc.call("validate.proxies", map[string]any{"proxies": nodes}, &validation); err != nil || len(validation.Issues) == len(nodes) {
		return errValidation
	}
	return nil
}
