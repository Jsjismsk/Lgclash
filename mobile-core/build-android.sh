#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

export ANDROID_HOME="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}"
export ANDROID_NDK_HOME="${ANDROID_NDK_HOME:-${NDK_HOME:-$ANDROID_HOME/ndk/29.0.14206865}}"
if [[ -n "${JAVA_HOME:-}" ]]; then export PATH="$JAVA_HOME/bin:$PATH"; fi

source ./prepare-overlay.sh
# Android binds only the profile and resource helpers. The main Go package
# still contains Mihomo's compatibility tests, but Kotlin cannot start it.
mkdir -p androidhelper
cat > androidhelper/helper.go <<'EOF'
package mobilecore

import core "liquidglassproxy/mobilecore"

func NetworkPlan(text, options string) (string, error) {
	return core.NetworkPlan(text, options)
}

func ValidateOptions(options string) error {
	return core.ValidateOptions(options)
}

func NormalizeSubscription(body string) (string, error) {
	return core.NormalizeSubscription(body)
}

func ProfileDefaults(text string) (string, error) {
	return core.ProfileDefaults(text)
}

func PrepareConcordProfile(text, options, mode string) (string, error) {
	return core.PrepareConcordProfile(text, options, mode)
}

func ValidateGeoData(home string) error {
	return core.ValidateGeoData(home)
}

func PrepareConcordResourceRoute(prepared string, port int, nonce, password string) (string, error) {
	return core.PrepareConcordResourceRoute(prepared, port, nonce, password)
}

func DownloadConcordGeoData(home, ipURL, siteURL string, verifyHashes bool, port int, password string) error {
	return core.DownloadConcordGeoData(home, ipURL, siteURL, verifyHashes, port, password)
}
EOF

# Keep gomobile and gobind on the exact version recorded in this module.
GOBIN="$tools" go install golang.org/x/mobile/cmd/gomobile golang.org/x/mobile/cmd/gobind
export PATH="$tools:$PATH"
gomobile bind -target="${MOBILE_TARGET:-android/arm64}" -androidapi 24 \
  -tags="$tags" -overlay="$tools/overlay.json" -trimpath -ldflags="-s -w" -o "$tools/mobilecore.aar" ./androidhelper
out="${LGCLASH_PROFILE_HELPER_AAR:-$core/../src-tauri/gen/android/app/libs/mobilecore.aar}"
mkdir -p "$(dirname "$out")"
mv "$tools/mobilecore.aar" "$out"
