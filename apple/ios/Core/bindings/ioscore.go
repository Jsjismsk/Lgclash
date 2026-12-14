// Package ioscore is the Objective-C interface used by the app and its VPN extension.
package ioscore

import core "liquidglassproxy/mobilecore"

func Normalize(configuration string) (string, error) {
	return core.AppleNormalize(configuration)
}

func NetworkPlan(configuration string) (string, error) {
	return core.AppleNetworkPlan(configuration)
}

func Start(configuration, home string, fd int64, mode string) error {
	return core.AppleStart(configuration, home, fd, mode)
}

func Stop() { core.Stop() }

func Command(action, first, second string) (string, error) {
	return core.AppleCommand(action, first, second)
}
