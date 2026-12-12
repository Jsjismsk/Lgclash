package mobilecore

import (
	"encoding/json"
	"testing"
	"time"
)

func TestNetworkSettings(t *testing.T) {
	previous := network
	defer func() { network = previous; testSeconds.Store(0) }()
	if ConfigureNetwork(`{"mtu":1400,"concurrent":"on","bypassLan":true,"dns":"192.0.2.1"}`) != nil {
		t.Fatal("valid network options")
	}
	for _, bad := range []string{`{}`, `{"mtu":127,"concurrent":"profile"}`, `{"mtu":1500,"concurrent":"on","dns":"172.19.0.2"}`, `{"mtu":1500,"concurrent":"on","dns":"invalid"}`} {
		if ConfigureNetwork(bad) == nil || network.MTU != 1400 {
			t.Fatal("invalid settings changed previous options")
		}
	}
	const yaml = "proxies:\n  - {name: example, type: http, server: 192.0.2.2, port: 8080}\n"
	raw, err := sanitized(yaml)
	if err != nil {
		t.Fatal(err)
	}
	network.apply(raw)
	if !raw.TCPConcurrent || len(raw.Rule) != 4 || raw.Rule[3] != "MATCH,GLOBAL" || raw.DNS.NameServer[0] != "192.0.2.1" {
		t.Fatal("overrides")
	}
	cfg, err := parseWithNetwork(yaml, t.TempDir(), network)
	if err != nil {
		t.Fatal(err)
	}
	release(cfg)
	unchanged, err := sanitized(yaml)
	if err != nil || len(unchanged.Rule) != 1 {
		t.Fatal("settings leaked into import")
	}
	if SetDelayTimeout(10) != nil || SetDelayTimeout(0) == nil || testTimeout() != 10*time.Second {
		t.Fatal("timeout")
	}
	if Resources() != "[]" || UpdateResource("DNS", "") == nil {
		t.Fatal("resource controls available offline")
	}
}

func TestResourceInventory(t *testing.T) {
	const profile = `
proxy-providers:
  nodes:
    type: inline
    payload:
      - {name: Local, type: http, server: 127.0.0.1, port: 8080}
rule-providers:
  sites:
    type: inline
    behavior: domain
    payload: [example.test]
rules:
  - RULE-SET,sites,DIRECT
  - MATCH,GLOBAL
`
	cfg, err := parseProfile(profile, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	active = cfg
	defer func() { active = nil; release(cfg) }()
	var list []resource
	if err := json.Unmarshal([]byte(Resources()), &list); err != nil || len(list) != 2 || list[0].Name != "nodes" || list[1].Name != "sites" || list[0].Kind != "Proxy" || list[1].Kind != "Rule" || list[0].Remote || list[1].Remote {
		t.Fatalf("unexpected resources: %#v", list)
	}
	if UpdateResource("Proxy", "nodes") == nil || UpdateResource("Rule", "sites") == nil || UpdateResource("Proxy", "unknown") == nil {
		t.Fatal("updating inline or missing provider should fail")
	}
}
