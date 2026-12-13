package mobilecore

import (
	"errors"
	"os"
	"path/filepath"
	"strings"

	"github.com/metacubex/mihomo/component/geodata"
	"github.com/metacubex/mihomo/component/geodata/router"
	"github.com/metacubex/mihomo/config"
	"google.golang.org/protobuf/encoding/protowire"
	"google.golang.org/protobuf/proto"
)

func configureGeoData(raw *config.RawConfig, home string) {
	// The Android installer supplies DAT files for both projects. A subscription
	// asking for an MMDB would otherwise fetch and use an unrelated database.
	if _, err := os.Stat(filepath.Join(home, "GeoIP.dat")); err == nil {
		raw.GeodataMode = true
	}
	// Mihomo caches matchers by category alone, even across core restarts.
	geodata.ClearGeoIPCache()
	geodata.ClearGeoSiteCache()
}

// ValidateGeoData checks a staged pair without changing the running core's
// home or matcher caches. Never pass untrusted lengths to the core's loader.
func ValidateGeoData(home string) error {
	for _, name := range []string{"GeoIP.dat", "GeoSite.dat"} {
		path := filepath.Join(home, name)
		stat, err := os.Stat(path)
		if err != nil || stat.Size() > 64<<20 || !stat.Mode().IsRegular() {
			return errors.New("资源文件不可用")
		}
		data, err := os.ReadFile(path)
		if err != nil || !validDatabase(data, name == "GeoIP.dat") {
			return errors.New("分流数据库格式无效")
		}
	}
	return nil
}

func validDatabase(data []byte, ip bool) bool {
	// Parse one category at a time. Both Mihomo DAT formats require a CN
	// category on first load, with the country code first in each entry.
	hasCN := false
	for len(data) > 0 {
		if data[0] != 10 {
			return false
		}
		entry, n := protowire.ConsumeBytes(data[1:])
		if n < 0 || len(entry) == 0 || entry[0] != 10 {
			return false
		}
		data = data[n+1:]
		code, size := protowire.ConsumeString(entry[1:])
		if size < 0 || code == "" || len(code) > 1024 {
			return false
		}
		if ip {
			var group router.GeoIP
			if proto.Unmarshal(entry, &group) != nil || group.CountryCode != code {
				return false
			}
			for _, cidr := range group.Cidr {
				width := len(cidr.Ip)
				if (width != 4 && width != 16) || cidr.Prefix > uint32(width*8) {
					return false
				}
			}
			hasCN = hasCN || (strings.EqualFold(code, "cn") && len(group.Cidr) > 0)
		} else {
			var group router.GeoSite
			if proto.Unmarshal(entry, &group) != nil || group.CountryCode != code {
				return false
			}
			for _, domain := range group.Domain {
				if domain.Value == "" || domain.Type < router.Domain_Plain || domain.Type > router.Domain_Full {
					return false
				}
			}
			hasCN = hasCN || (strings.EqualFold(code, "cn") && len(group.Domain) > 0)
		}
	}
	return hasCN
}
