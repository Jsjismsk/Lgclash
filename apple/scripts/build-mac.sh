#!/bin/bash
set -euo pipefail

apple_dir="$(cd "$(dirname "$0")/.." && pwd)"
repo_dir="$(cd "$apple_dir/.." && pwd)"
output_dir="$apple_dir/artifacts"
build_dir="$(mktemp -d "${TMPDIR:-/tmp}/lgclash-mac.XXXXXXXX")"
trap 'rm -rf "$build_dir"' EXIT
stage_dir="$build_dir/stage"
application="$stage_dir/Lgclash.app"
contents="$application/Contents"
resources="$contents/Resources"
app_version="$(node -p 'require(process.argv[1]).version' "$apple_dir/web/package.json")"
signing_identity="${APPLE_SIGN_IDENTITY:--}"
architectures="${MAC_ARCHS:-arm64 x86_64}"
native_binaries=()
core_binaries=()
device_binaries=()
tun_binaries=()
architecture_count=0

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Build the macOS installer on a Mac with the Xcode command line tools." >&2
  exit 1
fi
if [[ -n "${APPLE_NOTARY_PROFILE:-}" && "$signing_identity" == "-" ]]; then
  echo "Notarization requires APPLE_SIGN_IDENTITY for a Developer ID Application certificate." >&2
  exit 1
fi

mkdir -p "$contents/MacOS" "$resources/Web" "$output_dir"
# Keep the Finder layout tools isolated from both the app and the user's Python.
/usr/bin/python3 -m pip install --quiet --disable-pip-version-check --only-binary=:all: \
  --require-hashes --target "$build_dir/dmg-tools" -r "$apple_dir/scripts/installer-requirements.txt"
xcrun swift "$apple_dir/scripts/installer-background.swift" "$build_dir" "$app_version"
pnpm --dir "$apple_dir/web" install --frozen-lockfile
pnpm --dir "$apple_dir/web" build
ditto "$apple_dir/web/dist" "$resources/Web"
cp "$repo_dir/THIRD_PARTY_NOTICES.txt" "$resources/THIRD_PARTY_NOTICES.txt"
cp "$apple_dir/THIRD_PARTY_NOTICES.md" "$resources/APPLE_EFFECT_NOTICES.md"
mkdir -p "$resources/FontLicenses"
for license in "$apple_dir/web/node_modules"/@fontsource{,-variable}/*/LICENSE; do
  [[ -f "$license" ]] || continue
  package_dir="$(dirname "$license")"
  scope="$(basename "$(dirname "$package_dir")")"
  cp "$license" "$resources/FontLicenses/${scope#@}-$(basename "$package_dir").txt"
done
mkdir -p "$resources/Geo"
for database in Country.mmdb GeoIP.dat GeoSite.dat; do
  cp "$repo_dir/src-tauri/gen/android/app/src/main/assets/geo/$database.gzip" "$resources/Geo/"
done

# Only the small device broker needs to export the utun descriptor. Build it
# from a temporary copy with a getter, leaving the core and module cache intact.
export GOWORK=off
(
  cd "$repo_dir/mobile-core"
  go mod download github.com/metacubex/{mihomo,sing-tun}
  [[ "$(go list -m -f '{{.Version}} {{.Sum}}' github.com/metacubex/mihomo)" == \
    'v1.19.35 h1:rXnZaSUqbnq4DJ30zrYkatcN+y25HvyuRJJHy/OJKU0=' ]] || { echo "Unexpected Mihomo module." >&2; exit 1; }
  [[ "$(go list -m -f '{{.Version}} {{.Sum}}' github.com/metacubex/sing-tun)" == \
    'v0.4.30 h1:I2uduvwspsREhnEJ3PAOZKE/tIYgwy2TN/ipPWTBjNA=' ]] || { echo "Unexpected sing-tun module." >&2; exit 1; }
  cp -R "$(go list -m -f '{{.Dir}}' github.com/metacubex/sing-tun)" "$build_dir/sing-tun"
  chmod -R u+w "$build_dir/sing-tun"
  printf '%s\n' 'package tun' 'func (t *NativeTun) DeviceFD() int { return t.tunFd }' \
    > "$build_dir/sing-tun/devicefd_darwin.go"
  cp go.mod go.sum "$build_dir"
  # Keep temporary path names out of the signed helper's build metadata.
  cd "$build_dir"
  go mod edit -replace="github.com/metacubex/sing-tun=./sing-tun"
)

for architecture in $architectures; do
  case "$architecture" in
    arm64) go_arch="arm64" ;;
    x86_64) go_arch="amd64" ;;
    *) echo "Unsupported Mac architecture: $architecture" >&2; exit 1 ;;
  esac
  architecture_count=$((architecture_count + 1))
  xcrun swiftc -O -swift-version 5 -target "${architecture}-apple-macosx13.0" \
    "$apple_dir"/macos/*.swift -o "$build_dir/Lgclash-$architecture"
  (
    cd "$repo_dir/mobile-core"
    sources=()
    for file in ../apple/macos/core/*.go; do
      [[ "$file" == *_test.go ]] || sources+=("$file")
    done
    export GOOS=darwin GOARCH="$go_arch" CGO_ENABLED=0
    go build -trimpath -buildvcs=false -tags with_gvisor \
      -ldflags="-s -w -X github.com/metacubex/mihomo/constant.Version=v1.19.35" \
      -o "$build_dir/lgclash-core-$architecture" "${sources[@]}"
    go build -C "$build_dir" -trimpath -buildvcs=false -ldflags="-s -w" \
      -o "$build_dir/lgclash-device-$architecture" "$apple_dir/macos/tun-device/main.go"
  )
  native_binaries+=("$build_dir/Lgclash-$architecture")
  core_binaries+=("$build_dir/lgclash-core-$architecture")
  device_binaries+=("$build_dir/lgclash-device-$architecture")
done
if [[ "$architecture_count" == 0 ]]; then
  echo "Specify at least one Mac architecture." >&2
  exit 1
elif [[ "$architecture_count" == 1 ]]; then
  cp "${native_binaries[0]}" "$contents/MacOS/Lgclash"
  cp "${core_binaries[0]}" "$contents/MacOS/lgclash-core"
  cp "${device_binaries[0]}" "$contents/MacOS/lgclash-device"
  image_arch="$architectures"
else
  xcrun lipo -create "${native_binaries[@]}" -output "$contents/MacOS/Lgclash"
  xcrun lipo -create "${core_binaries[@]}" -output "$contents/MacOS/lgclash-core"
  xcrun lipo -create "${device_binaries[@]}" -output "$contents/MacOS/lgclash-device"
  image_arch="universal"
fi
chmod +x "$contents/MacOS/Lgclash" "$contents/MacOS/lgclash-core" "$contents/MacOS/lgclash-device"

iconset="$build_dir/Lgclash.iconset"
mkdir -p "$iconset"
for size in 16 32 128 256 512; do
  sips -s format png -z "$size" "$size" "$repo_dir/src/assets/icon.webp" \
    --out "$iconset/icon_${size}x${size}.png" >/dev/null
  double=$((size * 2))
  sips -s format png -z "$double" "$double" "$repo_dir/src/assets/icon.webp" \
    --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$iconset" -o "$resources/Lgclash.icns"

cat > "$contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "https://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Lgclash</string>
  <key>CFBundleDisplayName</key><string>Lgclash</string>
  <key>CFBundleIdentifier</key><string>com.liquidglassproxy.apple.macos</string>
  <key>CFBundleExecutable</key><string>Lgclash</string>
  <key>CFBundleIconFile</key><string>Lgclash.icns</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>$app_version</string>
  <key>CFBundleShortVersionString</key><string>$app_version</string>
  <key>CFBundleDevelopmentRegion</key><string>zh-Hans</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.utilities</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST

if [[ "$signing_identity" == "-" ]]; then
  sign_options=(--options runtime --sign -)
else
  sign_options=(--timestamp --options runtime --sign "$signing_identity")
fi
for executable in lgclash-device lgclash-core; do
  codesign --force "${sign_options[@]}" "$contents/MacOS/$executable"
done
# Validate callers by the signed code directory of the running adapter, including
# the Intel slice when the app is running in translation on Apple silicon.
requirement=""
for architecture in $architectures; do
  hash="$(codesign -d --verbose=4 --arch "$architecture" "$contents/MacOS/lgclash-core" 2>&1 |
    awk -F= '/^CDHash=/ {print $2}')"
  [[ "$hash" =~ ^[a-f0-9]{40}$ ]] || { echo "Missing adapter CDHash." >&2; exit 1; }
  requirement="${requirement:+$requirement or }cdhash H\\\"$hash\\\""
done
for architecture in $architectures; do
  xcrun clang -O2 -Wall -Wextra -Werror -arch "$architecture" -mmacosx-version-min=13.0 \
    "-DCLIENT_REQUIREMENT=\"$requirement\"" "$apple_dir/macos/tun-launcher.c" -framework Security \
    -framework CoreFoundation -o "$build_dir/lgclash-tun-$architecture"
  tun_binaries+=("$build_dir/lgclash-tun-$architecture")
done
xcrun lipo -create "${tun_binaries[@]}" -output "$contents/MacOS/lgclash-tun"
codesign --force "${sign_options[@]}" "$contents/MacOS/lgclash-tun"
daemon="com.liquidglassproxy.apple.tun.plist"
plutil -lint "$apple_dir/macos/$daemon"
cp "$apple_dir/macos/$daemon" "$resources/$daemon"
/usr/bin/shasum -a 256 "$contents/MacOS/lgclash-device" "$contents/MacOS/lgclash-tun" "$resources/$daemon" |
  /usr/bin/awk '{print $1}' > "$resources/TUN.sha256"
codesign --force "${sign_options[@]}" "$application"
codesign --verify --deep --strict "$application"
name="Lgclash-${app_version}-macOS-${image_arch}.dmg"
PYTHONPATH="$build_dir/dmg-tools" /usr/bin/python3 -s "$apple_dir/scripts/installer.py" "$application" "$build_dir/$name"
if [[ "$signing_identity" != "-" ]]; then
  codesign --force --timestamp --sign "$signing_identity" "$build_dir/$name"
fi
if [[ -n "${APPLE_NOTARY_PROFILE:-}" ]]; then
  xcrun notarytool submit "$build_dir/$name" --keychain-profile "$APPLE_NOTARY_PROFILE" --wait
  xcrun stapler staple "$build_dir/$name"
  xcrun stapler validate "$build_dir/$name"
fi
hdiutil verify "$build_dir/$name"
mv -f "$build_dir/$name" "$output_dir/$name"
(cd "$output_dir" && /usr/bin/shasum -a 256 "$name" > "$name.sha256")
echo "Installer: $output_dir/$name"
