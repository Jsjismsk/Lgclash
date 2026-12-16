#!/bin/bash
# Stage the two signed clients. The Windows host builds the ZIP for the same tag.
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
pnpm android:release
./apple/scripts/build-mac.sh "$@"
"$ANDROID_HOME/build-tools/37.0.0/aapt" dump badging "$android/$apk" | grep -F "versionCode='$build_number' versionName='$version'" >/dev/null
(cd "$android" && shasum -a 256 -c "$apk.sha256")
(cd "$apple" && shasum -a 256 -c "$dmg.sha256")
out="artifacts/v$version"
mkdir -p "$out"
cp "$android/$apk" "$android/$apk.sha256" "$apple/$dmg" "$apple/$dmg.sha256" \
  THIRD_PARTY_NOTICES.txt apple/THIRD_PARTY_NOTICES.md "$out/"
if [[ "$commit" == "$(git rev-parse HEAD)" ]] && [[ -z "$(git status --porcelain)" ]]; then
  printf '%s\n' "$commit" > "$out/.commit"
else
  rm -f "$out/.commit"
  echo "Local preview only. Commit changes before building for publication." >&2
fi
echo "Android and macOS staged in $out. For a new release, add the matching Windows ZIP, SHA-256 and .build.json."
