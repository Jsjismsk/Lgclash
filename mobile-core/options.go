package mobilecore

import (
	"encoding/json"
	"errors"
	"sort"
	"sync/atomic"
	"time"

	"github.com/metacubex/mihomo/component/resolver"
	P "github.com/metacubex/mihomo/constant/provider"
)

var testSeconds atomic.Int32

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
