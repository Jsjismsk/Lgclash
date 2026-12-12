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
  echo "Unexpected Mihomo version or checksum. Review the logging overlay before upgrading." >&2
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
printf '{"Replace":{"%s":"%s"}}\n' "$executor" "$tools/executor.go" > "$tools/overlay.json"

mkdir "$tools/core"
cp go.mod go.sum ./*.go "$tools/core/"
cd "$tools/core"
go mod edit -replace="$module=$tools/mihomo"
