#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
source ./prepare-overlay.sh
export MOBILECORE_TEST_GEO="$core/../src-tauri/gen/android/app/src/main/assets/geo"
go test -race -tags=with_gvisor -overlay="$tools/overlay.json" "$@" ./...
