package main

import (
	"bytes"
	"compress/gzip"
	"compress/zlib"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"io"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/metacubex/age"
	"go.yaml.in/yaml/v3"
	"golang.org/x/text/encoding/simplifiedchinese"
	"golang.org/x/text/encoding/unicode"
)

const exampleNode = `{"name":"上海","type":"socks5","server":"192.0.2.1","port":1080}`
const exampleJSON = `{"proxies":[` + exampleNode + `]}`

func compressBody(t *testing.T, input []byte, useGzip bool) []byte {
	t.Helper()
	var result bytes.Buffer
	var writer io.WriteCloser
	if useGzip {
		writer = gzip.NewWriter(&result)
	} else {
		writer = zlib.NewWriter(&result)
	}
	if _, err := writer.Write(input); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	return result.Bytes()
}

func TestSubscriptionBody(t *testing.T) {
	source := []byte(exampleJSON)
	gb, err := simplifiedchinese.GB18030.NewEncoder().Bytes(source)
	if err != nil {
		t.Fatal(err)
	}
	le, _ := unicode.UTF16(unicode.LittleEndian, unicode.UseBOM).NewEncoder().Bytes(source)
	be, _ := unicode.UTF16(unicode.BigEndian, unicode.UseBOM).NewEncoder().Bytes(source)
	for _, sample := range []struct {
		name, charset string
		data          []byte
	}{
		{"utf8-bom", "GB18030", append([]byte{0xef, 0xbb, 0xbf}, source...)},
		{"incorrect-charset", "unknown", source},
		{"utf16le", "UTF-8", le},
		{"utf16be", "", be},
		{"gb18030", "gb18030", gb},
		{"gzip-gb18030", "GB18030", compressBody(t, gb, true)},
		{"zlib-utf16", "", compressBody(t, le, false)},
	} {
		t.Run(sample.name, func(t *testing.T) {
			got, err := readSubscription(sample.data, sample.charset)
			if err != nil || !bytes.Equal(got, source) {
				t.Fatalf("decoded %q: %v", got, err)
			}
		})
	}
	oversize := bytes.Repeat([]byte{'x'}, maxProfileSize+1)
	for name, data := range map[string][]byte{
		"empty": nil, "invalid-utf8": {0xc3, 0x00}, "incomplete-utf16": {0xff, 0xfe, 'a'},
		"corrupt-gzip": {0x1f, 0x8b, 0x00}, "corrupt-zlib": {0x78, 0x9c, 0x00},
		"raw-over-limit": oversize, "gzip-over-limit": compressBody(t, oversize, true),
		"zlib-over-limit": compressBody(t, oversize, false),
	} {
		t.Run(name, func(t *testing.T) {
			if _, err := readSubscription(data, ""); err == nil {
				t.Fatal("accepted invalid or oversized response")
			}
		})
	}
}

// These synthetic subscriptions use reserved IPs and .invalid hosts. The
// packaged Concord process validates them without starting a network engine.
func subscriptionValidator(t *testing.T) (*concordRPC, string) {
	t.Helper()
	bin := os.Getenv("LGCLASH_TEST_CONCORD")
	if bin == "" {
		t.Skip("set LGCLASH_TEST_CONCORD to the bundled concord executable")
	}
	home := t.TempDir()
	rpc, err := openConcord(bin)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(rpc.close)
	if _, err = rpc.initialize(home); err != nil {
		t.Fatal(err)
	}
	return rpc, home
}

func TestSubscriptionLinks(t *testing.T) {
	rpc, home := subscriptionValidator(t)
	const uuid = "01234567-89ab-4def-8123-456789abcdef"
	vmess := base64.StdEncoding.EncodeToString([]byte(`{"ps":"vm","add":"192.0.2.3","port":443,"id":"` + uuid + `","aid":0,"net":"tcp","tls":"tls"}`))
	samples := []struct{ scheme, link, field, expected string }{
		{"ss", "ss://YWVzLTEyOC1nY206ZGVtbw@192.0.2.1:8388#ss", "cipher", "aes-128-gcm"},
		{"socks5", "socks5://192.0.2.2:1080#DIRECT", "name", "DIRECT (2)"},
		{"vmess", "vmess://" + vmess, "uuid", uuid},
		{"vless", "vless://" + uuid + "@192.0.2.4:443?security=tls&type=ws&host=example.invalid&path=%2Fws#ws", "network", "ws"},
		{"trojan", "trojan://demo@192.0.2.5:443?sni=example.invalid#tr", "sni", "example.invalid"},
		{"hysteria2", "hy2://demo@192.0.2.6:443?sni=example.invalid#hy", "password", "demo"},
		{"http", "https://demo:demo@192.0.2.7:443/#TLS", "skip-cert-verify", "false"},
		{"http", "http://192.0.2.8:8888#plain", "port", "8888"},
		{"tuic", "tuic://" + uuid + ":demo@192.0.2.9:443?congestion_control=bbr&alpn=h3&sni=example.invalid#tuic", "congestion-controller", "bbr"},
		{"anytls", "anytls://password@192.0.2.10:443?sni=example.invalid#any", "sni", "example.invalid"},
		{"naive", "naive+https://name:demo@192.0.2.11:443#naive", "username", "name"},
		{"hysteria", "hysteria://192.0.2.12:443?auth=demo&upmbps=10&downmbps=30&peer=example.invalid#hy1", "auth_str", "demo"},
		{"mieru", "mierus://user:pwd@192.0.2.13:2999?port=2999&protocol=TCP#mieru", "transport", "TCP"},
	}
	links := []string{"# sample", "unknown://unsupported", "https://example.invalid:443/subscribe?token=synthetic"}
	for _, sample := range samples {
		links = append(links, sample.link)
	}
	raw := []byte(strings.Join(links, "\r\n"))
	encoded := base64.RawURLEncoding.EncodeToString(raw)
	listJSON, _ := json.Marshal(links)
	listYAML, _ := yaml.Marshal(links)
	for name, body := range map[string][]byte{
		"plain": raw, "wrapped-base64url": []byte(encoded[:52] + "\n \t" + encoded[52:]),
		"base64": []byte(base64.StdEncoding.EncodeToString(raw)), "json-array": listJSON, "yaml-array": listYAML,
	} {
		t.Run(name, func(t *testing.T) {
			result, err := normalize(rpc, body, home, importOptions{subscription: true})
			if err != nil {
				t.Fatal(err)
			}
			var config profileRoutes
			if err := yaml.Unmarshal(result, &config); err != nil || len(config.Proxies) != len(samples) || len(config.Groups) != 1 ||
				!slices.Equal(config.Rules, []string{"MATCH,PROXY"}) {
				t.Fatalf("bad routing or missing nodes: %v", err)
			}
			members := config.Groups[0]["proxies"].([]any)
			for index, sample := range samples {
				node := config.Proxies[index]
				if node["type"] != sample.scheme || node["server"] != fmt.Sprintf("192.0.2.%d", index+1) ||
					fmt.Sprint(node[sample.field]) != sample.expected || members[index] != node["name"] {
					t.Errorf("%s changed: %v", sample.scheme, node)
				}
			}
		})
	}
}

func TestSubscriptionJSONEscapes(t *testing.T) {
	rpc, home := subscriptionValidator(t)
	const node = `{"name":"\ud83c\uddf8\ud83c\uddec 新加坡 | A: B #1 \\ud83c\\uddf8","type":"socks5","server":"192.0.2.51","port":1234}`
	for name, raw := range map[string]string{"array": "[" + node + "]", "object": `{"proxies":[` + node + `]}`} {
		t.Run(name, func(t *testing.T) {
			got, err := normalize(rpc, []byte(raw), home, importOptions{subscription: true})
			if err != nil {
				t.Fatal(err)
			}
			var profile profileRoutes
			if yaml.Unmarshal(got, &profile) != nil || len(profile.Proxies) != 1 || profile.Proxies[0]["name"] != `🇸🇬 新加坡 | A: B #1 \ud83c\uddf8` {
				t.Fatalf("JSON string changed: %s", got)
			}
		})
	}
	duplicate := strings.Replace(node, `"name":`, `"name":"other","name":`, 1)
	if _, err := normalize(rpc, []byte("["+duplicate+"]"), home, importOptions{subscription: true}); err == nil {
		t.Fatal("accepted JSON with duplicate keys")
	}
}

func TestSubscriptionProfiles(t *testing.T) {
	rpc, home := subscriptionValidator(t)
	const complete = `# full subscription with aliases
base: &base
  type: socks5
  server: 192.0.2.1
  port: 1080
proxies:
  - {<<: *base, name: 上海}
  - {<<: *base, name: tokyo, port: 7890}
proxy-groups:
  - {name: 自动, type: url-test, proxies: [上海, tokyo], url: https://example.invalid/204, interval: 600}
  - {name: 手动, type: select, proxies: [自动, DIRECT]}
rules:
  - DOMAIN-SUFFIX,example.invalid,自动
  - MATCH,手动
dns:
  enable: true
  nameserver: [system]
  nameserver-policy:
    +.z.example.invalid: [system]
    +.a.example.invalid: [system]
`
	for name, body := range map[string][]byte{
		"complete": []byte(complete), "base64-complete": []byte(base64.RawStdEncoding.EncodeToString([]byte(complete))),
		"gzip-complete": compressBody(t, []byte(complete), true), "zlib-complete": compressBody(t, []byte(complete), false),
		"yaml-node-array": []byte("- " + exampleNode), "json-node-array": []byte("[" + exampleNode + "]"),
		"base64-json": []byte(base64.URLEncoding.EncodeToString([]byte(exampleJSON))),
		"json":        []byte(exampleJSON), "mixed-quality": []byte("proxies: [" + exampleNode + ", {name: other, type: unsupported}]"),
	} {
		t.Run(name, func(t *testing.T) {
			got, err := normalize(rpc, body, home, importOptions{subscription: true})
			if err != nil {
				t.Fatal(err)
			}
			var config profileRoutes
			if err := yaml.Unmarshal(got, &config); err != nil || len(config.Proxies) == 0 ||
				config.Proxies[0]["name"] != "上海" || config.Proxies[0]["port"] != 1080 {
				t.Fatalf("lost fields: %v", err)
			}
			if strings.Contains(name, "complete") {
				if len(config.Proxies) != 2 || config.Proxies[1]["port"] != 7890 || len(config.Groups) != 2 ||
					config.Groups[0]["type"] != "url-test" || !slices.Equal(config.Rules, []string{"DOMAIN-SUFFIX,example.invalid,自动", "MATCH,手动"}) ||
					bytes.Index(got, []byte("+.z.")) >= bytes.Index(got, []byte("+.a.")) {
					t.Fatal("lost policy, ordering or references")
				}
			} else if !slices.Equal(config.Rules, []string{"MATCH,PROXY"}) {
				t.Fatal("missing generated selector rule")
			}
		})
	}
	t.Run("inherited providers", func(t *testing.T) {
		input := `base: &base
  proxy-providers:
    1: {type: http, url: https://example.invalid:8443/another-list}
    local: {type: inline, payload: [` + exampleNode + `]}
    remote: {type: http, url: https://example.invalid/nodes, path: ../wrong}
  rule-providers:
    domains: {type: inline, behavior: domain, payload: [example.invalid]}
<<: *base
`
		got, err := normalize(rpc, []byte(input), home, importOptions{subscription: true})
		if err != nil {
			t.Fatal(err)
		}
		root, err := parseProfile(got)
		if err != nil {
			t.Fatal(err)
		}
		applied, err := prepareProfile(root, 7897, "rule")
		if err != nil {
			t.Fatal(err)
		}
		var config profileRoutes
		if err := yaml.Unmarshal(applied, &config); err != nil || len(config.Providers) != 3 || len(config.Groups) != 1 ||
			!strings.HasPrefix(fmt.Sprint(config.Providers["remote"]["path"]), "providers/proxy-") ||
			!bytes.Contains(applied, []byte("rule-providers:")) || fmt.Sprint(config.Groups[0]["use"]) != "[1 local remote]" {
			t.Fatalf("merged provider missing or unsanitized: %v", err)
		}
	})
	t.Run("REALITY numeric short ID", func(t *testing.T) {
		input := `- name: Reality
  type: vless
  server: 192.0.2.1
  port: 443
  tls: true
  servername: edge.invalid
  uuid: 01234567-89ab-4def-8123-456789abcdef
  reality-opts:
    public-key: BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc
    short-id: 00001234
`
		got, err := normalize(rpc, []byte(input), home, importOptions{subscription: true})
		if err != nil || !bytes.Contains(got, []byte(`short-id: "00001234"`)) {
			t.Fatalf("short ID changed: %s %v", got, err)
		}
	})
}

func TestSubscriptionFailures(t *testing.T) {
	rpc, home := subscriptionValidator(t)
	for name, data := range map[string]string{
		"empty nodes":             "proxies: []\nrules: [\"MATCH,DIRECT\"]",
		"rules only":              "rules: [\"MATCH,DIRECT\"]",
		"html with embedded link": "<html>\nsocks5://192.0.2.1:1080\n</html>",
		"api error":               `{"success":false,"token":"synthetic"}`,
		"API url":                 "https://example.invalid:443/subscribe?token=synthetic",
		"URL only with token":     "https://example.invalid:443/?token=synthetic",
		"unsupported":             "proxies: [{name: node, type: unsupported, server: 192.0.2.1, port: 1080}]",
		"invalid port":            "proxies: [{name: node, type: socks5, server: 192.0.2.1, port: 65536}]",
		"zero port":               "proxies: [{name: node, type: socks5, server: 192.0.2.1, port: 0}]",
		"zero port share link":    "socks5://192.0.2.1:0#bad",
		"empty inline":            "proxy-providers: {sample: {type: inline, payload: []}}",
		"bad inline":              "proxy-providers: {sample: {type: inline, payload: [{name: broken, type: unsupported}]}}",
		"file provider":           "proxy-providers: {p: {type: file, path: ../bad}}",
		"provider invalid port":   "proxy-providers: {p: {type: http, url: https://example.invalid:65536/bad}}",
		"multiple documents":      selectorFixture + "---\nsocks5://192.0.2.1:1080",
		"duplicate key":           selectorFixture + "proxies: []",
		"malformed array":         "[{name: MissingType}]",
		"invalid yaml":            "proxies: [",
		"rule provider only":      "payload: [DOMAIN,example.invalid]",
		"bad base64":              "aW52YWxpZA??",
		"bad URL":                 "vless://invalid%2f",
		"credential echo":         "proxies: [{name: node, type: trojan, password: synthetic}]",
	} {
		t.Run(name, func(t *testing.T) {
			got, err := normalize(rpc, []byte(data), home, importOptions{subscription: true})
			if err == nil || got != nil || strings.Contains(err.Error(), "synthetic") {
				t.Fatalf("bad error result: %v", err)
			}
		})
	}
	if _, err := normalize(rpc, []byte("rules: [\"MATCH,DIRECT\"]"), home, importOptions{}); err != nil {
		t.Fatalf("local rules-only profiles must remain usable: %v", err)
	}
}

func TestSubscriptionAGE(t *testing.T) {
	rpc, home := subscriptionValidator(t)
	key, err := age.GenerateX25519Identity()
	if err != nil {
		t.Fatal(err)
	}
	var raw bytes.Buffer
	out, err := age.Encrypt(&raw, key.Recipient())
	if err != nil {
		t.Fatal(err)
	}
	if _, err = out.Write([]byte(exampleJSON)); err != nil {
		t.Fatal(err)
	}
	if err = out.Close(); err != nil {
		t.Fatal(err)
	}
	armor := pem.EncodeToMemory(&pem.Block{Type: "AGE ENCRYPTED FILE", Bytes: raw.Bytes()})
	for name, input := range map[string][]byte{"binary": raw.Bytes(), "armor": armor, "gzip": compressBody(t, armor, true)} {
		t.Run(name, func(t *testing.T) {
			got, err := normalize(rpc, input, home, importOptions{ageKey: key.String(), subscription: true})
			if err != nil || !bytes.Contains(got, []byte("上海")) {
				t.Fatalf("cannot decrypt: %v", err)
			}
		})
	}
	for name, secret := range map[string]string{"missing": "", "invalid": "synthetic"} {
		t.Run(name, func(t *testing.T) {
			got, err := normalize(rpc, raw.Bytes(), home, importOptions{ageKey: secret, subscription: true})
			if err == nil || got != nil || strings.Contains(err.Error(), "synthetic") {
				t.Fatal("missing or bad AGE key was not rejected cleanly")
			}
		})
	}
}
