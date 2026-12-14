#!/usr/bin/env bash
set -euo pipefail

project="$(cd "$(dirname "$0")" && pwd -P)"
revision=b7828ab388e230a3cb85219d937a35a52be93cb7
cache="${LGCLASH_CONCORD_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/lgclash/concord}"
source_dir="${LGCLASH_CONCORD_SOURCE:-$cache/ios-$revision}"
output="$project/build/Frameworks"
export RUSTUP_TOOLCHAIN="${RUSTUP_TOOLCHAIN:-stable}"
export IPHONEOS_DEPLOYMENT_TARGET=16.4
export CONCORD_PRODUCT_NAME=Lgclash
export CONCORD_TSNET_REQUIRED=0

for tool in cargo rustc cmake; do
  command -v "$tool" >/dev/null || { echo "Missing build tool: $tool" >&2; exit 1; }
done
for sdk in iphoneos iphonesimulator; do
  xcrun --sdk "$sdk" --show-sdk-path >/dev/null 2>&1 || {
    echo "Missing the $sdk SDK. Select a full Xcode installation with DEVELOPER_DIR." >&2; exit 1;
  }
done
for target in aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios; do
  rust_lib="$(rustc --print target-libdir --target "$target")"
  if [[ ! -d "$rust_lib" ]]; then
    echo "Install Rust target $target with rustup target add --toolchain $RUSTUP_TOOLCHAIN $target." >&2
    exit 1
  fi
done

mkdir -p "$cache" "$output"
stage="$(mktemp -d "$cache/stage-ios.XXXXXXXX")"
trap 'rm -rf "$stage"' EXIT
if [[ ! -d "$source_dir" && -z "${LGCLASH_CONCORD_SOURCE:-}" ]]; then
  git init --quiet "$stage/source"
  git -C "$stage/source" fetch --depth=1 --no-tags https://github.com/concord-net/concord.git "$revision"
  git -C "$stage/source" checkout --quiet --detach FETCH_HEAD
  mv "$stage/source" "$source_dir"
fi
if [[ "$(git -C "$source_dir" rev-parse HEAD)" != "$revision" ]] ||
   [[ -n "$(git -C "$source_dir" status --porcelain)" ]]; then
  echo "Concord must be an unmodified checkout of $revision." >&2
  exit 1
fi
source_dir="$(cd "$source_dir" && pwd -P)"
target_dir="$source_dir/target"
for target in aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios; do
  sdk=iphonesimulator
  if [[ "$target" == aarch64-apple-ios ]]; then sdk=iphoneos; fi
  (
    cd "$source_dir"
    export SDKROOT="$(xcrun --sdk "$sdk" --show-sdk-path)"
    # This host entry point is cross-platform; only logcat and the Android
    # shared-library build flags are Android-specific. Its inherited-TUN
    # lifecycle also fits the data channel furnished by NEPacketTunnelFlow.
    cargo rustc --release --locked --target "$target" --target-dir "$target_dir" \
      -p concord-android --lib --crate-type staticlib
  )
done

mkdir -p "$stage/device" "$stage/simulator" "$stage/Headers"
cp "$project"/Core/ConcordHeaders/* "$stage/Headers/"
cp "$target_dir/aarch64-apple-ios/release/libconcord.a" "$stage/device/libConcordHost.a"
xcrun lipo -create "$target_dir/aarch64-apple-ios-sim/release/libconcord.a" \
  "$target_dir/x86_64-apple-ios/release/libconcord.a" -output "$stage/simulator/libConcordHost.a"
xcrun xcodebuild -create-xcframework \
  -library "$stage/device/libConcordHost.a" -headers "$stage/Headers" \
  -library "$stage/simulator/libConcordHost.a" -headers "$stage/Headers" \
  -output "$stage/ConcordHost.xcframework"
rm -rf "$output/ConcordHost.xcframework"
ditto "$stage/ConcordHost.xcframework" "$output/ConcordHost.xcframework"
cp "$source_dir/LICENSE" "$output/Concord-LICENSE.txt"
cp "$source_dir/THIRD_PARTY_NOTICES.md" "$output/Concord-THIRD-PARTY-NOTICES.md"
