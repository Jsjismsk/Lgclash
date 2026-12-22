#!/bin/bash
set -euo pipefail

apple_dir="$(cd "$(dirname "$0")/.." && pwd)"
bin="$(mktemp -d "${TMPDIR:-/tmp}/lgclash-mac-tests.XXXXXXXX")"
trap 'rm -rf "$bin"' EXIT

(
  cd "$apple_dir/../mobile-core"
  export CGO_ENABLED=0
  sources=()
  for file in ../apple/macos/core/*.go; do
    [[ "$file" == *_test.go ]] || sources+=("$file")
  done
  go build -tags with_gvisor -o "$bin/lgclash-core" "${sources[@]}"
  LGCLASH_TEST_CORE="$bin/lgclash-core" go test -tags with_gvisor -count=1 ../apple/macos/core/*.go
  go test -count=1 ../apple/macos/tun-device/*.go
)
for suite in MacSubscriptionTests MacUpdatesTests; do
  xcrun swiftc -swift-version 5 "$apple_dir"/macos/{MacSupport,MacProxySelections,MacUpdates}.swift \
    "$apple_dir/macos/tests/$suite.swift" -o "$bin/$suite"
  "$bin/$suite"
done
for suite in MacOfflineSelectionTests MacSessionLimitTests; do
  xcrun swiftc -swift-version 5 "$apple_dir"/macos/{MacSupport,MacProxySelections,MacProxyRuntime,MacSystemProxy,MacTunService}.swift \
    "$apple_dir/macos/tests/$suite.swift" -o "$bin/$suite"
  "$bin/$suite"
done
xcrun swiftc -swift-version 5 "$apple_dir"/macos/{MacSupport,MacProxySelections,MacTunService,tests/MacTunServiceTests}.swift \
  -o "$bin/MacTunServiceTests"
"$bin/MacTunServiceTests" "$apple_dir/macos/com.liquidglassproxy.apple.tun.plist"
xcrun swiftc -swift-version 5 "$apple_dir"/macos/{MacSupport,MacProxySelections,WorkspaceWindow,tests/MacWorkspaceTests}.swift \
  -o "$bin/MacWorkspaceTests"
"$bin/MacWorkspaceTests"
node --test "$apple_dir"/web/tests/*.test.mjs
