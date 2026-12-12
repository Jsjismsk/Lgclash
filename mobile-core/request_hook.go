//go:build mihomo_overlay

package mobilecore

import (
	"time"

	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/dns"
	"github.com/metacubex/mihomo/tunnel"
	"github.com/metacubex/mihomo/tunnel/statistic"
)

var _ logResolver = dns.Resolvers{}

// The checked build overlay adds this callback to the staged Mihomo module.
// Install it exactly once, before any listener can handle packets.
func init() {
	tunnel.BeginMobileRequest = func(m *C.Metadata) func(C.Rule, C.Proxy, statistic.Tracker) func() {
		start := time.Now()
		owner := flowOwner(m)
		return func(rule C.Rule, proxy C.Proxy, tracker statistic.Tracker) func() {
			return observeRequest(start, owner, m, rule, proxy, tracker)
		}
	}
}
