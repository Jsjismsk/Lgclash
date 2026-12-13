#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

tools="${ANDROID_HOME:?Set ANDROID_HOME}/build-tools/37.0.0"
keys="${LSCLA_SIGNING_DIR:-$HOME/.android/lscla-release}"
out="src-tauri/gen/android/app/build/outputs/apk/universal/release"
version="$(node --print 'require("./package.json").version')"
artifact="Lgclash-v$version-android-arm64-v8a.apk"
if [[ ! -r "$keys/release.p12" || ! -r "$keys/store.pass" ]]; then
    echo "Missing release keystore or password file in LSCLA_SIGNING_DIR" >&2
    exit 1
fi

cd "$out"
for asset in Country.mmdb GeoIP.dat GeoSite.dat LoyalGeoSite.dat; do
    unzip -p app-universal-release-unsigned.apk "assets/geo/$asset.gzip" | gzip -t
done
for library in libconcord.so liblgclash_concord_jni.so libgojni.so; do
    unzip -tq app-universal-release-unsigned.apk "lib/arm64-v8a/$library"
done
"$tools/zipalign" -c -P 16 4 app-universal-release-unsigned.apk
"$tools/apksigner" sign --ks "$keys/release.p12" --ks-key-alias lscla \
    --ks-pass "file:$keys/store.pass" --out "$artifact" app-universal-release-unsigned.apk
"$tools/apksigner" verify --verbose --print-certs "$artifact"
shasum -a 256 "$artifact" > "$artifact.sha256"
printf 'Signed APK: %s/%s\n' "$out" "$artifact"
