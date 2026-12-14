#!/usr/bin/env bash
set -euo pipefail

project="$(cd "$(dirname "$0")" && pwd -P)"
root="$(cd "$project/../.." && pwd -P)"
output="$project/build/Frameworks"
command -v go >/dev/null || { echo 'Go 1.26 or newer is required.' >&2; exit 1; }
xcrun --sdk iphoneos --show-sdk-path >/dev/null 2>&1 || {
  echo 'The iPhoneOS SDK is unavailable. Select a full Xcode installation with DEVELOPER_DIR or xcode-select.' >&2
  exit 1
}
export GOWORK=off
tools="$(mktemp -d /tmp/lgclash-ios-profile.XXXXXXXX)"
trap 'rm -rf "$tools"' EXIT
mkdir "$tools/core"
cp "$root/mobile-core/"*.go "$root/mobile-core/go.mod" "$root/mobile-core/go.sum" "$tools/core/"
cd "$tools/core"

cp "$project/Core/apple_runtime.go" "$project/Core/concord_profile.go" ./
mkdir ioscore
cp "$project/Core/bindings/ioscore.go" ioscore/
GOBIN="$tools" go install golang.org/x/mobile/cmd/gomobile golang.org/x/mobile/cmd/gobind
export PATH="$tools:$PATH"

gomobile bind -target=ios,iossimulator -iosversion=16.4 \
  -trimpath -ldflags='-s -w' -o "$tools/Ioscore.xcframework" ./ioscore
mkdir -p "$output"
rm -rf "$output/Ioscore.xcframework"
ditto "$tools/Ioscore.xcframework" "$output/Ioscore.xcframework"
