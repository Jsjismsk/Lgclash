#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
source ./prepare-overlay.sh
go test -race -tags=with_gvisor -overlay="$tools/overlay.json" "$@" ./...
