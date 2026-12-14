#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

export ANDROID_HOME="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}"
export ANDROID_NDK_HOME="${ANDROID_NDK_HOME:-${NDK_HOME:-$ANDROID_HOME/ndk/29.0.14206865}}"
if [[ -n "${JAVA_HOME:-}" ]]; then export PATH="$JAVA_HOME/bin:$PATH"; fi

source ./prepare-overlay.sh
# Keep gomobile and gobind on the exact version recorded in this module.
GOBIN="$tools" go install golang.org/x/mobile/cmd/gomobile golang.org/x/mobile/cmd/gobind
export PATH="$tools:$PATH"
gomobile bind -target="${MOBILE_TARGET:-android/arm64}" -androidapi 24 \
  -tags="$tags" -overlay="$tools/overlay.json" -trimpath -ldflags="-s -w $version_flags" -o "$tools/mobilecore.aar" .
out="$core/../src-tauri/gen/android/app/libs"
mkdir -p "$out"
mv "$tools/mobilecore.aar" "$out/mobilecore.aar"
