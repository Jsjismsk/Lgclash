#!/bin/bash
# Both updaters read the same tag. Only stage the release once both builds pass.
set -euo pipefail
cd "$(dirname "$0")/.."
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export NDK_HOME="${NDK_HOME:-$ANDROID_HOME/ndk/29.0.14206865}"
unset MAC_ARCHS
build_number="$(node scripts/version.mjs --build-number)"
version="$(node -p 'require("./package.json").version')"
apk="Lgclash-v$version-android-arm64-v8a.apk"
dmg="Lgclash-$version-macOS-universal.dmg"
android="src-tauri/gen/android/app/build/outputs/apk/universal/release"
apple=apple/artifacts
commit="$(git rev-parse HEAD)"
# Native outputs are in separate trees. Both builds must finish before
# anything can be staged, even if one of the builds fails.
mac_pid=""
if [[ "${LGCLASH_PARALLEL_BUILD:-0}" == 1 ]]; then
  ./apple/scripts/build-mac.sh "$@" &
  mac_pid=$!
fi
# Rust panic locations can otherwise include the build account's home directory.
(
  flags=(-C link-arg=-Wl,-z,max-page-size=16384
    "--remap-path-prefix=$HOME=/build/home" "--remap-path-prefix=$PWD=/build/lgclash")
  IFS=$'\x1f'
  export CARGO_ENCODED_RUSTFLAGS="${flags[*]}"
  unset IFS
  pnpm android:release
) &
android_pid=$!
status=0
wait "$android_pid" || status=$?
if [[ -n "$mac_pid" ]]; then
  wait "$mac_pid" || status=$?
elif [[ "$status" == 0 ]]; then
  ./apple/scripts/build-mac.sh "$@"
fi
if [[ "$status" != 0 ]]; then exit "$status"; fi
"$ANDROID_HOME/build-tools/37.0.0/aapt" dump badging "$android/$apk" | grep -F "versionCode='$build_number' versionName='$version'" >/dev/null
(cd "$android" && shasum -a 256 -c "$apk.sha256")
(cd "$apple" && shasum -a 256 -c "$dmg.sha256")
out="artifacts/v$version"
mkdir -p "$out"
cp "$android/$apk" "$android/$apk.sha256" "$apple/$dmg" "$apple/$dmg.sha256" \
  THIRD_PARTY_NOTICES.txt apple/THIRD_PARTY_NOTICES.md "$out/"
if [[ "$commit" == "$(git rev-parse HEAD)" ]] && [[ -z "$(git status --porcelain)" ]]; then
  printf '%s\n' "$commit" > "$out/.commit"
  signing=local
  if [[ "${APPLE_SIGN_IDENTITY:--}" != "-" ]]; then
    signing=developer
    if [[ -n "${APPLE_NOTARY_PROFILE:-}" ]]; then signing=notarized; fi
  fi
  printf '%s\n' "$signing" > "$out/.mac-signing"
else
  rm -f "$out/.commit"
  echo "Local preview only. Commit changes before building for publication." >&2
fi
echo "Unified release: $out"
