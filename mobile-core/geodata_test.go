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
)

func TestBundledGeoData(t *testing.T) {
	assets := os.Getenv("MOBILECORE_TEST_GEO")
	if assets == "" {
		assets = "../src-tauri/gen/android/app/src/main/assets/geo"
	}
	home := t.TempDir()
	for name, digest := range map[string]string{
		"Country.mmdb": "83d74f5ddede7aa8a842e4025318f5428e06db969593a9210b92c80b17c09c1d",
		"GeoSite.dat":  "abd006f37ee36c8fb3c3ea0b6ca1c5770a641798c1e38775cf5886942ed43d7f",
	} {
		file, err := os.Open(filepath.Join(assets, name+".gzip"))
		if err != nil {
			t.Fatal(err)
		}
		defer file.Close()
		stream, err := gzip.NewReader(file)
		if err != nil {
			t.Fatal(err)
		}
		data, err := io.ReadAll(stream)
		stream.Close()
		if err != nil || fmt.Sprintf("%x", sha256.Sum256(data)) != digest {
			t.Fatalf("invalid bundled routing data: %s", name)
		}
		if err := os.WriteFile(filepath.Join(home, name), data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	yaml := strings.Replace(sample, "  - MATCH", `  - GEOSITE,cn,DIRECT
  - GEOIP,private,DIRECT,no-resolve
  - GEOIP,CN,DIRECT
  - MATCH`, 1)
	if _, err := Validate(yaml, home); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(home, "geoip.metadb")); !os.IsNotExist(err) {
		t.Fatal("validation should use the bundled country database")
	}
}
