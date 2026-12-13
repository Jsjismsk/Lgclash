#!/usr/bin/env bash
set -euo pipefail

project="$(cd "$(dirname "$0")/.." && pwd -P)"
revision=b7828ab388e230a3cb85219d937a35a52be93cb7
cache="${LGCLASH_CONCORD_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/lgclash/concord}"
source_dir="${LGCLASH_CONCORD_SOURCE:-$cache/$revision}"
target=aarch64-linux-android
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}"
ndk="${ANDROID_NDK_HOME:-${NDK_HOME:-$sdk/ndk/29.0.14206865}}"
case "$(uname -s)" in
  Darwin) platform=darwin-x86_64 ;;
  Linux) platform=linux-x86_64 ;;
  *) echo "Concord's Android build requires macOS or Linux." >&2; exit 1 ;;
esac
llvm="$ndk/toolchains/llvm/prebuilt/$platform"
clang="$llvm/bin/aarch64-linux-android24-clang"
destination="$project/src-tauri/gen/android/app/src/main/jniLibs/arm64-v8a"

for tool in cargo rustc cmake; do
  command -v "$tool" >/dev/null || { echo "Missing build tool: $tool" >&2; exit 1; }
done
test -x "$clang" || { echo "Missing Android NDK compiler at $clang" >&2; exit 1; }
mkdir -p "$cache"
stage="$(mktemp -d "$cache/stage.XXXXXXXX")"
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
export RUSTUP_TOOLCHAIN="${RUSTUP_TOOLCHAIN:-stable}"
rust_lib="$(cd "$source_dir" && rustc --print target-libdir --target "$target")"
test -d "$rust_lib" || { echo "Install Rust's $target standard library first." >&2; exit 1; }

export ANDROID_NDK_HOME="$ndk"
export CC_aarch64_linux_android="$clang"
export CXX_aarch64_linux_android="$clang++"
export AR_aarch64_linux_android="$llvm/bin/llvm-ar"
export CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER="$clang"
export CARGO_TARGET_AARCH64_LINUX_ANDROID_RUSTFLAGS="-C link-arg=-Wl,-z,max-page-size=16384"
export CFLAGS_aarch64_linux_android=-DNDEBUG CXXFLAGS_aarch64_linux_android=-DNDEBUG
export BORING_BSSL_RUST_CPPLIB=c++_static
export BINDGEN_EXTRA_CLANG_ARGS_aarch64_linux_android="--sysroot=$llvm/sysroot --target=aarch64-linux-android24"
export CONCORD_PRODUCT_NAME=Lgclash
# The app includes the Rust core. Concord's optional Tailscale library is not packaged.
export CONCORD_TSNET_REQUIRED=0
printf 'set(ANDROID_ABI "arm64-v8a")\nset(ANDROID_PLATFORM "android-24")\ninclude("%s/build/cmake/android.toolchain.cmake")\n' \
  "$ndk" > "$stage/android.cmake"
toolchain_hash="$(shasum -a 256 "$stage/android.cmake" | cut -d' ' -f1)"
toolchains="$cache/toolchains"
mkdir -p "$toolchains"
export CMAKE_TOOLCHAIN_FILE_aarch64_linux_android="$toolchains/$toolchain_hash.cmake"
if ! cmp -s "$stage/android.cmake" "$CMAKE_TOOLCHAIN_FILE_aarch64_linux_android"; then
  mv "$stage/android.cmake" "$CMAKE_TOOLCHAIN_FILE_aarch64_linux_android"
fi

build_dir="$source_dir/target"
(
  cd "$source_dir"
  cargo build --release --locked --target "$target" --target-dir "$build_dir" -p concord-android
)
library="$build_dir/$target/release/libconcord.so"
"$clang" -std=c11 -Wall -Wextra -Werror -O2 -shared -fvisibility=hidden \
  -Wl,-z,max-page-size=16384 -Wl,-z,defs -Wl,-soname,liblgclash_concord_jni.so \
  "$project/scripts/concord-jni.c" -L"$(dirname "$library")" -lconcord -o "$stage/liblgclash_concord_jni.so"
"$llvm/bin/llvm-strip" --strip-unneeded "$stage/liblgclash_concord_jni.so"
if ! "$llvm/bin/llvm-readelf" --dynamic "$stage/liblgclash_concord_jni.so" |
   awk '/NEEDED/ && /\[libconcord\.so\]$/ { found = 1 } END { exit !found }'; then
  echo "Concord JNI must depend on libconcord.so by its packaged name." >&2
  exit 1
fi

for object in "$library" "$stage/liblgclash_concord_jni.so"; do
  alignments="$("$llvm/bin/llvm-readelf" --program-headers --wide "$object" | awk '$1 == "LOAD" {print $NF}')"
  test -n "$alignments"
  while read -r alignment; do
    (( alignment >= 16384 )) || { echo "Incompatible ELF alignment in $object" >&2; exit 1; }
  done <<< "$alignments"
done

mkdir -p "$destination"
for object in "$library" "$stage/liblgclash_concord_jni.so"; do
  name="$(basename "$object")"
  if ! cmp -s "$object" "$destination/$name"; then
    incoming="$(mktemp "$destination/.concord.XXXXXXXX")"
    cp "$object" "$incoming"
    mv "$incoming" "$destination/$name"
  fi
done
printf 'Concord %s staged for Android ARM64.\n' "$revision"
