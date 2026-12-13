package mobilecore

import (
	"compress/gzip"
	"crypto/sha256"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/metacubex/mihomo/component/geodata"
	"github.com/metacubex/mihomo/component/geodata/router"
	"google.golang.org/protobuf/proto"
)

func TestBundledGeoData(t *testing.T) {
	assets := os.Getenv("MOBILECORE_TEST_GEO")
	if assets == "" {
		assets = "../src-tauri/gen/android/app/src/main/assets/geo"
	}
	home := t.TempDir()
	install := func(asset, dest, digest string) {
		t.Helper()
		file, err := os.Open(filepath.Join(assets, asset+".gzip"))
		if err != nil {
			t.Fatal(err)
		}
		defer file.Close()
		stream, err := gzip.NewReader(file)
		if err != nil {
			t.Fatal(err)
		}
		defer stream.Close()
		data, err := io.ReadAll(stream)
		if err != nil || fmt.Sprintf("%x", sha256.Sum256(data)) != digest {
			t.Fatalf("invalid bundled routing data: %s", asset)
		}
		if err := os.WriteFile(filepath.Join(home, dest), data, 0600); err != nil {
			t.Fatal(err)
		}
	}

	install("GeoIP.dat", "GeoIP.dat", "51f2d65dc6427334235b09e1477963c087241d25f0c16bbf9da744d1f4b51013")
	yaml := strings.Replace(sample, "  - MATCH", `  - GEOSITE,cn,DIRECT
  - GEOIP,private,DIRECT,no-resolve
  - GEOIP,CN,DIRECT
  - MATCH`, 1)
	for name, digest := range map[string]string{
		"GeoSite.dat":      "abd006f37ee36c8fb3c3ea0b6ca1c5770a641798c1e38775cf5886942ed43d7f",
		"LoyalGeoSite.dat": "eebe2743c40a65d3197f272c853bfd48cde5a4b86fb40f0d6c55ec3ad46b23cb",
	} {
		install(name, "GeoSite.dat", digest)
		if err := ValidateGeoData(home); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if _, err := Validate(yaml, home); err != nil {
			t.Fatal(err)
		}
		if _, err := os.Stat(filepath.Join(home, "geoip.metadb")); !os.IsNotExist(err) {
			t.Fatal("validation should use the bundled DAT files")
		}
	}
}

func TestInvalidGeoData(t *testing.T) {
	// A small GeoIP entry with one IPv4 record. A URL targeting the wrong
	// database, a truncated response or a malformed length must be rejected.
	data := []byte{10, 12, 10, 2, 'C', 'N', 18, 6, 10, 4, 1, 2, 3, 4}
	if !validDatabase(data, true) || validDatabase(data, false) {
		t.Fatal("did not distinguish GeoIP from GeoSite")
	}
	for _, invalid := range [][]byte{nil, data[:12], append(data, 10, 255), []byte("<html>")} {
		if validDatabase(invalid, true) || validDatabase(invalid, false) {
			t.Fatal("accepted malformed geo data")
		}
	}
}

func TestGeoDataReloadReplacesMatchers(t *testing.T) {
	home := t.TempDir()
	yaml := strings.Replace(sample, "  - MATCH", "  - GEOSITE,cn,DIRECT\n  - MATCH", 1)
	for _, host := range []string{"before.example", "after.example"} {
		data, err := proto.Marshal(&router.GeoSiteList{Entry: []*router.GeoSite{{
			CountryCode: "CN", Domain: []*router.Domain{{Type: router.Domain_Full, Value: host}},
		}}})
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(home, "GeoSite.dat"), data, 0600); err != nil {
			t.Fatal(err)
		}
		if _, err := Validate(yaml, home); err != nil {
			t.Fatal(err)
		}
		matcher, err := geodata.LoadGeoSiteMatcher("cn")
		if err != nil || !matcher.ApplyDomain(host) {
			t.Fatalf("stale GeoSite matcher for %s: %v", host, err)
		}
	}
}
