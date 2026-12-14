// This file is staged beside mobile-core's profile sources by build-core.sh.
package mobilecore

import (
	"bytes"
	"compress/gzip"
	"compress/zlib"
	"errors"
	"io"
	"strings"

	"go.yaml.in/yaml/v3"
)

const appleNetworkOptions = `{"TunEnabled":true,"DNSHijack":true}`

// AppleNormalize also accepts a rules-only Clash profile. The shared network
// parser expects an outbound, so provide a dedicated DIRECT node in that case.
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

func ApplePrepareConcord(configuration, mode string) (string, error) {
	return PrepareConcordProfile(configuration, appleNetworkOptions, mode)
}

// URLSession decodes HTTP content-encoding. Also accept raw gzip or zlib
// downloads when the server omits the HTTP header.
func AppleExpandSubscriptionBody(body []byte) ([]byte, error) {
	if len(body) == 0 || len(body) > maxSubscriptionBytes {
		return nil, errSubscriptionTooLarge
	}
	var reader io.ReadCloser
	var err error
	source := bytes.NewReader(body)
	switch {
	case bytes.HasPrefix(body, []byte{0x1f, 0x8b}):
		reader, err = gzip.NewReader(source)
	case len(body) >= 2 && body[0] == 0x78 && (0x7800|int(body[1]))%31 == 0:
		reader, err = zlib.NewReader(source)
	default:
		return body, nil
	}
	if err != nil {
		return nil, errSubscriptionInvalid
	}
	defer reader.Close()
	plain, err := io.ReadAll(io.LimitReader(reader, maxSubscriptionBytes+1))
	if err != nil {
		return nil, errSubscriptionInvalid
	}
	if len(plain) > maxSubscriptionBytes {
		return nil, errSubscriptionTooLarge
	}
	return plain, nil
}
