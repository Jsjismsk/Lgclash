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
cd "$root/mobile-core"
source ./prepare-overlay.sh

cp "$project/Core/apple_runtime.go" ./apple_runtime.go
mkdir ioscore
cp "$project/Core/bindings/ioscore.go" ioscore/
GOBIN="$tools" go install golang.org/x/mobile/cmd/gomobile golang.org/x/mobile/cmd/gobind
export PATH="$tools:$PATH"

gomobile bind -target=ios,iossimulator -iosversion=16.4 -tags="$tags" -overlay="$tools/overlay.json" \
  -trimpath -ldflags='-s -w' -o "$tools/Ioscore.xcframework" ./ioscore
mkdir -p "$output"
ditto "$tools/Ioscore.xcframework" "$output/Ioscore.xcframework"
