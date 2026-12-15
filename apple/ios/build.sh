#!/usr/bin/env bash
set -euo pipefail

project="$(cd "$(dirname "$0")" && pwd -P)"
root="$(cd "$project/../.." && pwd -P)"
mode="${1:-unsigned}"
case "$mode" in
  unsigned | simulator | archive | project) ;;
  *) echo 'Usage: build.sh [unsigned|simulator|archive|project]' >&2; exit 2 ;;
esac
xcrun --sdk iphoneos --show-sdk-path >/dev/null 2>&1 || {
  echo 'The iPhoneOS SDK is unavailable. Install full Xcode and set DEVELOPER_DIR to its Contents/Developer directory.' >&2
  exit 1
}
for tool in pnpm xcodegen; do
  command -v "$tool" >/dev/null || { echo "Missing build tool: $tool" >&2; exit 1; }
done
if [[ "$mode" == archive && -z "${DEVELOPMENT_TEAM:-}" ]]; then
  echo 'Set DEVELOPMENT_TEAM to the Apple Developer team configured for both bundle IDs and the App Group.' >&2
  exit 1
fi

node "$root/scripts/version.mjs" --check
pnpm --dir "$root/apple/web" install --frozen-lockfile
pnpm --dir "$root/apple/web" build
"$project/build-core.sh"
"$project/build-concord.sh"

output="$project/build"
mkdir -p "$output/Geo" "$output/Assets.xcassets/AppIcon.appiconset"
rm -rf "$output/Web"
ditto "$root/apple/web/dist" "$output/Web"
for file in Country.mmdb GeoSite.dat; do
  gzip -dc "$root/src-tauri/gen/android/app/src/main/assets/geo/$file.gzip" > "$output/Geo/$file"
done
cp "$root/THIRD_PARTY_NOTICES.txt" "$output/Web/THIRD_PARTY_NOTICES.txt"
cp "$root/apple/THIRD_PARTY_NOTICES.md" "$output/Web/APPLE-THIRD-PARTY-NOTICES.md"
cp "$output/Frameworks/Concord-LICENSE.txt" "$output/Frameworks/Concord-THIRD-PARTY-NOTICES.md" "$output/Web/"
swift "$project/render-icon.swift" "$root/src-tauri/icons/icon.png" "$output/Assets.xcassets/AppIcon.appiconset/AppIcon.png"
cat > "$output/Assets.xcassets/Contents.json" <<'JSON'
{"info":{"author":"xcode","version":1}}
JSON
cat > "$output/Assets.xcassets/AppIcon.appiconset/Contents.json" <<'JSON'
{"images":[{"filename":"AppIcon.png","idiom":"universal","platform":"ios","size":"1024x1024"}],"info":{"author":"xcode","version":1}}
JSON

cd "$project"
xcodegen generate --spec project.yml
if [[ "$mode" == project ]]; then
  printf 'Xcode project: %s/LGClash.xcodeproj\n' "$project"
  exit 0
fi
version="$(node -p 'require("../../package.json").version')"
bundle_id="${IOS_BUNDLE_ID:-com.liquidglassproxy.apple.ios}"
app_group="${IOS_APP_GROUP:-group.$bundle_id}"
arguments=(-project LGClash.xcodeproj -scheme Lgclash -derivedDataPath "$output/DerivedData"
  "LG_BUNDLE_ID=$bundle_id" "LG_APP_GROUP=$app_group" "MARKETING_VERSION=$version")
case "$mode" in
  unsigned)
    xcodebuild "${arguments[@]}" -configuration Release -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO build
    ;;
  simulator)
    xcodebuild "${arguments[@]}" -configuration Debug -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
    ;;
  archive)
    provisioning=()
    if [[ "${IOS_ALLOW_PROVISIONING_UPDATES:-0}" == 1 ]]; then provisioning=(-allowProvisioningUpdates); fi
    xcodebuild "${arguments[@]}" ${provisioning[@]+"${provisioning[@]}"} -configuration Release -destination 'generic/platform=iOS' \
      "DEVELOPMENT_TEAM=$DEVELOPMENT_TEAM" -archivePath "$output/Lgclash.xcarchive" archive
    if [[ -n "${EXPORT_OPTIONS_PLIST:-}" ]]; then
      xcodebuild -exportArchive ${provisioning[@]+"${provisioning[@]}"} -archivePath "$output/Lgclash.xcarchive" \
        -exportOptionsPlist "$EXPORT_OPTIONS_PLIST" -exportPath "$output/export"
    fi
    ;;
esac
