// Package ioscore is the Objective-C interface used by the app and its VPN extension.
package ioscore

import core "liquidglassproxy/mobilecore"

func Normalize(configuration string) (string, error) {
	return core.AppleNormalize(configuration)
}

func NetworkPlan(configuration string) (string, error) {
	return core.AppleNetworkPlan(configuration)
}

func PrepareConcord(configuration, mode string) (string, error) {
	return core.ApplePrepareConcord(configuration, mode)
}

func ExpandSubscriptionBody(body []byte) ([]byte, error) {
	return core.AppleExpandSubscriptionBody(body)
}
