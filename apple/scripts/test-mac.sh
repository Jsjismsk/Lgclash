#!/bin/bash
set -euo pipefail

apple_dir="$(cd "$(dirname "$0")/.." && pwd)"
bin="$(mktemp -d "${TMPDIR:-/tmp}/lgclash-mac-tests.XXXXXXXX")"
trap 'rm -rf "$bin"' EXIT

# Exercise the adapter built from this checkout, even if the provided Concord
# binary lives in a previously installed app.
if [[ -n "${LGCLASH_TEST_CONCORD:-}" ]]; then
  cp "$LGCLASH_TEST_CONCORD" "$bin/concord"
else
  case "$(uname -m)" in
    arm64) target=aarch64-apple-darwin ;;
    x86_64) target=x86_64-apple-darwin ;;
    *) echo "Unsupported Mac architecture." >&2; exit 1 ;;
  esac
  "$apple_dir/macos/build-concord.sh" "$target" "$bin/concord"
fi
export LGCLASH_TEST_CONCORD="$bin/concord"
(
  cd "$apple_dir/../mobile-core"
  export CGO_ENABLED=0
  sources=()
  for file in ../apple/macos/core/*.go; do
    [[ "$file" == *_test.go ]] || sources+=("$file")
  done
  go build -o "$bin/lgclash-core" "${sources[@]}"
  go test -count=1 ../apple/macos/core/*.go
)
for suite in MacSubscriptionTests MacUpdatesTests; do
  xcrun swiftc -swift-version 5 "$apple_dir"/macos/{MacSupport,MacProxySelections,MacUpdates}.swift \
    "$apple_dir/macos/tests/$suite.swift" -o "$bin/$suite"
  "$bin/$suite"
done
node --test "$apple_dir"/web/tests/*.test.mjs
