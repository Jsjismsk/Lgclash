package mobilecore

import (
	"encoding/json"
	"errors"
	"net/netip"
	"sort"
	"sync/atomic"
	"time"

	"github.com/metacubex/mihomo/component/resolver"
	"github.com/metacubex/mihomo/config"
	P "github.com/metacubex/mihomo/constant/provider"
)

type networkOptions struct {
	MTU        int
	Concurrent string
	BypassLAN  bool
	DNS        string
}

var network = networkOptions{MTU: 1500}
var testSeconds atomic.Int32

// ConfigureNetwork is applied before establishing the VPN. Validation of
// downloaded YAML and offline tests always use the unmodified subscription.
func ConfigureNetwork(options string) error {
	mu.Lock()
	defer mu.Unlock()
	if active != nil {
		return errRunning
	}
	var next networkOptions
	if json.Unmarshal([]byte(options), &next) != nil || next.MTU < 1280 || next.MTU > 9000 ||
		(next.Concurrent != "profile" && next.Concurrent != "on" && next.Concurrent != "off") {
		return errors.New("无效的网络设置")
	}
	if next.DNS != "" {
		ip, err := netip.ParseAddr(next.DNS)
		if err != nil || !ip.Is4() || ip.IsUnspecified() || ip.IsMulticast() || next.DNS == vpnDNS {
			return errors.New("无效的 DNS 地址")
		}
	}
	network = next
	return nil
}

func (o networkOptions) apply(raw *config.RawConfig) {
	if o.Concurrent != "" && o.Concurrent != "profile" {
		raw.TCPConcurrent = o.Concurrent == "on"
	}
	if o.BypassLAN {
		raw.Rule = append([]string{"IP-CIDR,10.0.0.0/8,DIRECT,no-resolve", "IP-CIDR,172.16.0.0/12,DIRECT,no-resolve", "IP-CIDR,192.168.0.0/16,DIRECT,no-resolve"}, raw.Rule...)
	}
	if o.DNS != "" {
		raw.DNS.NameServer = []string{o.DNS}
		raw.DNS.Fallback = nil
	}
}

func SetDelayTimeout(seconds int) error {
	switch seconds {
	case 3, 5, 10, 15:
		testSeconds.Store(int32(seconds))
		return nil
	default:
		return errors.New("无效的测速超时")
	}
}
func testTimeout() time.Duration {
	if seconds := testSeconds.Load(); seconds > 0 {
		return time.Duration(seconds) * time.Second
	}
	return delayTimeout
}

type resource struct {
	Kind   string `json:"kind"`
	Name   string `json:"name"`
	Count  int    `json:"count"`
	Remote bool   `json:"remote"`
}

func Resources() string {
	mu.Lock()
	defer mu.Unlock()
	if active == nil {
		return "[]"
	}
	items := []resource{}
	add := func(p P.Provider, count int) {
		if p.VehicleType() != P.Compatible {
			items = append(items, resource{p.Type().String(), p.Name(), count, p.VehicleType() == P.HTTP})
		}
	}
	for _, p := range active.Providers {
		add(p, p.Count())
	}
	for _, p := range active.RuleProviders {
		add(p, p.Count())
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].Kind != items[j].Kind {
			return items[i].Kind < items[j].Kind
		}
		return items[i].Name < items[j].Name
	})
	body, _ := json.Marshal(items)
	return string(body)
}

// Clear DNS answers or update a registered provider. Never forward provider
// URLs, headers or raw errors back to the WebView.
func UpdateResource(kind, name string) (err error) {
	mu.Lock()
	defer mu.Unlock()
	if active == nil {
		return errStopped
	}
	failure := errors.New("资源更新失败")
	defer func() {
		if recover() != nil {
			err = failure
		}
	}()
	var p P.Provider
	switch kind {
	case "Proxy":
		p = active.Providers[name]
	case "Rule":
		p = active.RuleProviders[name]
	case "DNS":
		// resolver.ClearCache dispatches asynchronously. Clear both caches
		// before returning, keeping DNS transports and FakeIP mappings alive.
		// Mihomo's default resolver includes the proxy and direct resolvers.
		if r := resolver.DefaultResolver; r != nil {
			r.ClearCache()
		}
		if r := resolver.SystemResolver; r != nil {
			r.ClearCache()
		}
		return nil
	}
	if p == nil || p.VehicleType() != P.HTTP || p.Update() != nil {
		return failure
	}
	return nil
}
