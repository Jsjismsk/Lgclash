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
if [[ "$(shasum -a 256 < "$tools/tunnel.go" | cut -d' ' -f1)" != c90dea960e37f874cf4dc3f5910d3afbb93e31991dbf750879722799c56e30fa ]]; then
  echo "Unexpected request observer output." >&2
  exit 1
fi
# Distinguish synthesized answers from ordinary private IPs. Keep diagnostic
# lookups on the profile's resolver without changing its cache or the TUN reply.
service="$tools/mihomo/dns/service.go"
if [[ "$(shasum -a 256 < "$service" | cut -d' ' -f1)" != 2d5803377be49be45192d3aae77952deb251efcbd620657f19c6ecd1bbbf43e3 ]]; then
  echo "Unexpected DNS service. Review the Fake-IP observer." >&2
  exit 1
fi
patch -s -o "$tools/service.go" "$service" < dns-log.patch
if [[ "$(shasum -a 256 < "$tools/service.go" | cut -d' ' -f1)" != eae96d61e87c4bc3516694d0b93930ac920c2750871642509b80391faf176cd0 ]]; then
  echo "Unexpected DNS observer output." >&2
  exit 1
fi
printf '{"Replace":{"%s":"%s","%s":"%s","%s":"%s"}}\n' "$executor" "$tools/executor.go" "$tunnel" "$tools/tunnel.go" "$service" "$tools/service.go" > "$tools/overlay.json"
tags=with_gvisor,mihomo_overlay
version="$(go list -m -f '{{.Version}}' "$module")"
version_flags="-X $module/constant.Version=$version"

mkdir "$tools/core"
cp go.mod go.sum ./*.go "$tools/core/"
cd "$tools/core"
go mod edit -replace="$module=$tools/mihomo"
