package mobilecore

import (
	"slices"
	"testing"

	"go.yaml.in/yaml/v3"
)

func TestMergeProfileOverridesKeepsOutboundsAndOrderedPolicies(t *testing.T) {
	const profile = `
proxies:
  - name: local-test
    type: direct
config-extension: stay
dns:
  enable: true
  nameserver: [192.0.2.1]
  fallback: [192.0.2.2]
rules: [MATCH, local-test]
`
	const settings = `{"enabled":true,"yaml":"dns: {enable: true}\nrules: ['DOMAIN,existing.example,DIRECT']","dnsEnabled":"off","nameserver":"192.0.2.3\n192.0.2.4","fallback":"[]","prependRules":"DOMAIN,first.example,REJECT","mtu":1450}`
	text, err := MergeProfileOverrides(profile, settings)
	if err != nil {
		t.Fatal(err)
	}
	var result struct {
		Proxies []map[string]any `yaml:"proxies"`
		Custom  string           `yaml:"config-extension"`
		Rules   []string         `yaml:"rules"`
		Tun     struct{ MTU int }
		DNS     struct {
			Enable     bool
			Nameserver []string
			Fallback   []string
		}
	}
	if err := yaml.Unmarshal([]byte(text), &result); err != nil {
		t.Fatal(err)
	}
	if len(result.Proxies) != 1 || result.Custom != "stay" || result.Tun.MTU != 1450 || result.DNS.Enable ||
		!slices.Equal(result.DNS.Nameserver, []string{"192.0.2.3", "192.0.2.4"}) || len(result.DNS.Fallback) != 0 ||
		!slices.Equal(result.Rules, []string{"DOMAIN,first.example,REJECT", "DOMAIN,existing.example,DIRECT"}) {
		t.Fatalf("incorrect override result: %+v", result)
	}
}

func TestMergeProfileOverridesRejectsListenersAndPreservesDisabledText(t *testing.T) {
	const profile = "rules: ['MATCH,DIRECT']\n"
	for _, settings := range []string{
		`{"enabled":true,"yaml":"external-controller: 0.0.0.0:9090"}`,
		`{"enabled":true,"yaml":"tun: {auto-route: true}"}`,
		`{"enabled":true,"mtu":100}`,
	} {
		if _, err := MergeProfileOverrides(profile, settings); err == nil {
			t.Fatal("invalid override was accepted")
		}
	}
	text, err := MergeProfileOverrides(profile, `{"enabled":false,"mtu":100}`)
	if err != nil || text != profile {
		t.Fatal("disabled overrides must leave profile text unchanged")
	}
}
