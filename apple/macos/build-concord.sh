#!/usr/bin/env bash
set -euo pipefail

if [[ "$#" != 2 ]]; then
  echo "Usage: $0 <aarch64-apple-darwin|x86_64-apple-darwin> <output>" >&2
  exit 2
fi
target="$1"
case "$target" in
  aarch64-apple-darwin|x86_64-apple-darwin) ;;
  *) echo "Unsupported Concord target: $target" >&2; exit 2 ;;
esac
output="$(cd "$(dirname "$2")" && pwd -P)/$(basename "$2")"
revision=b7828ab388e230a3cb85219d937a35a52be93cb7
cache="${LGCLASH_CONCORD_CACHE:-${XDG_CACHE_HOME:-$HOME/Library/Caches}/lgclash/concord}"
source_dir="${LGCLASH_CONCORD_SOURCE:-$cache/$revision}"
for tool in cargo rustc cmake; do
  command -v "$tool" >/dev/null || { echo "Missing build tool: $tool" >&2; exit 1; }
done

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

export RUSTUP_TOOLCHAIN="${RUSTUP_TOOLCHAIN:-stable}"
export MACOSX_DEPLOYMENT_TARGET=13.0
export CONCORD_TSNET_REQUIRED=0
export CARGO_PROFILE_RELEASE_LTO=thin CARGO_PROFILE_RELEASE_CODEGEN_UNITS=8
(
  cd "$source_dir"
  rust_lib="$(rustc --print target-libdir --target "$target")"
  test -d "$rust_lib" || { echo "Install Rust's $target standard library first." >&2; exit 1; }
  cargo build --release --locked --target "$target" --target-dir "$PWD/target" -p concord-desktop
  install -m 0755 "$PWD/target/$target/release/concord" "$output"
)
