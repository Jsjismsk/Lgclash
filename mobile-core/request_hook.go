//go:build mihomo_overlay

package mobilecore

import "github.com/metacubex/mihomo/tunnel"

// The checked build overlay adds this callback to the staged Mihomo module.
// Install it exactly once, before any listener can handle packets.
func init() {
	tunnel.ObserveMobileRequest = observeRequest
}
