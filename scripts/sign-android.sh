#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

tools="${ANDROID_HOME:?Set ANDROID_HOME}/build-tools/37.0.0"
keys="${LSCLA_SIGNING_DIR:-$HOME/.android/lscla-release}"
out="src-tauri/gen/android/app/build/outputs/apk/universal/release"
root="$PWD"
version="$(node --print 'require("./package.json").version')"
artifact="Lgclash-v$version-android-arm64-v8a.apk"
if [[ ! -r "$keys/release.p12" || ! -r "$keys/store.pass" ]]; then
    echo "Missing release keystore or password file in LSCLA_SIGNING_DIR" >&2
    exit 1
fi

cd "$out"
unzip -p app-universal-release-unsigned.apk assets/licenses/THIRD_PARTY_NOTICES.txt | cmp - "$root/THIRD_PARTY_NOTICES.txt"
unzip -p app-universal-release-unsigned.apk assets/licenses/font-licenses.txt | cmp - "$root/public/font-licenses.txt"
for asset in Country.mmdb GeoIP.dat GeoSite.dat LoyalGeoSite.dat; do
    unzip -p app-universal-release-unsigned.apk "assets/geo/$asset.gzip" | gzip -t
done
unzip -tq app-universal-release-unsigned.apk "lib/arm64-v8a/libgojni.so"
if unzip -Z1 app-universal-release-unsigned.apk | grep -E '^lib/[^/]+/lib(concord|lgclash_concord_jni)\.so$' >/dev/null; then
    echo "Unexpected legacy native runtime in the APK" >&2
    exit 1
fi
"$tools/zipalign" -c -P 16 4 app-universal-release-unsigned.apk
"$tools/apksigner" sign --ks "$keys/release.p12" --ks-key-alias lscla \
    --ks-pass "file:$keys/store.pass" --out "$artifact" app-universal-release-unsigned.apk
"$tools/apksigner" verify --verbose --print-certs "$artifact"
shasum -a 256 "$artifact" > "$artifact.sha256"
printf 'Signed APK: %s/%s\n' "$out" "$artifact"
