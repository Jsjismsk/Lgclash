package mobilecore

import (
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
