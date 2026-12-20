#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
source ./prepare-overlay.sh
# Darwin's sing-tun Close runs dscacheutil even for an externally supplied
# socket pair. This host-side Android suite never installs a DNS service on
# the Mac. Isolate just that command in the throwaway test dependency.
if [[ "$(go env GOOS)" == darwin ]]; then
  tun=github.com/metacubex/sing-tun
  cp -R "$(go list -m -f '{{.Dir}}' "$tun")" "$tools/test-tun"
  chmod -R u+w "$tools/test-tun"
  darwin="$tools/test-tun/tun_darwin.go"
  grep -qF 'defer flushDNSCache(t.options.Logger)' "$darwin"
  sed 's/defer flushDNSCache(t.options.Logger)/if t.options.FileDescriptor == 0 { defer flushDNSCache(t.options.Logger) }/' \
    "$darwin" > "$tools/tun-for-tests.go"
  mv "$tools/tun-for-tests.go" "$darwin"
  go mod edit -replace="$tun=$tools/test-tun"
fi
export MOBILECORE_TEST_GEO="$core/../src-tauri/gen/android/app/src/main/assets/geo"
go test -race -tags="$tags" -overlay="$tools/overlay.json" -ldflags="$version_flags" "$@" ./...
