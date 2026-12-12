# Sourced by build-android.sh and test.sh from the mobile-core directory.
# Go disallows overlays under GOMODCACHE. Keep the checked-out project and
# cached dependency intact by staging both modules in a disposable directory.
export GOWORK=off
core="$PWD"
tools="$(mktemp -d /tmp/mobilecore.XXXXXXXX)"
trap 'rm -rf "$tools"' EXIT
tools="$(cd "$tools" && pwd -P)"

module=github.com/metacubex/mihomo
go mod download "$module"
if [[ "$(go list -m -f '{{.Version}} {{.Sum}}' "$module")" != 'v1.19.35 h1:rXnZaSUqbnq4DJ30zrYkatcN+y25HvyuRJJHy/OJKU0=' ]]; then
  echo "Unexpected Mihomo version or checksum. Review the overlays before upgrading." >&2
  exit 1
fi

cp -R "$(go list -m -f '{{.Dir}}' "$module")" "$tools/mihomo"
chmod -R u+w "$tools/mihomo"
executor="$tools/mihomo/hub/executor/executor.go"
if [[ "$(shasum -a 256 < "$executor" | cut -d' ' -f1)" != a5a19f24a2d163c2ac0887b13077eadfc0328c51427fa7f809c2301733326c7d ]]; then
  echo "Unexpected executor.go. Review the logging overlay before upgrading." >&2
  exit 1
fi

# Mobilecore initializes SILENT once. Avoid concurrent writes to the same
# value while Go finalizers are logging the disposal of rejected profiles.
sed 's/log\.SetLevel(cfg\.General\.LogLevel)/if log.Level() != cfg.General.LogLevel { log.SetLevel(cfg.General.LogLevel) }/' \
  "$executor" > "$tools/executor.go"
grep -qF 'if log.Level() != cfg.General.LogLevel' "$tools/executor.go"

# Observe dial outcomes and relay completion, including connections too short
# for polling. The callback is installed only in this staged build.
tunnel="$tools/mihomo/tunnel/tunnel.go"
if [[ "$(shasum -a 256 < "$tunnel" | cut -d' ' -f1)" != 9248f1e12b2db0abd17babcaf82a0b8333d76f44021ecabc62a41bd3c0b87771 ]]; then
  echo "Unexpected tunnel.go. Review the request observer before upgrading." >&2
  exit 1
fi
patch -s -o "$tools/tunnel.go" "$tunnel" < request.patch
if [[ "$(shasum -a 256 < "$tools/tunnel.go" | cut -d' ' -f1)" != 8a03b98df1349c28b8c9006cd2f5d4565352077c587a305d2d9a2a23ce0ebdab ]]; then
  echo "Unexpected request observer output." >&2
  exit 1
fi
printf '{"Replace":{"%s":"%s","%s":"%s"}}\n' "$executor" "$tools/executor.go" "$tunnel" "$tools/tunnel.go" > "$tools/overlay.json"
tags=with_gvisor,mihomo_overlay

mkdir "$tools/core"
cp go.mod go.sum ./*.go "$tools/core/"
cd "$tools/core"
go mod edit -replace="$module=$tools/mihomo"
