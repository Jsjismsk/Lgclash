package mobilecore

import (
	"regexp"
	"strings"
	"testing"

	"go.yaml.in/yaml/v3"
)

const concordCacheProfile = `
proxy-providers:
  Shared:
    type: http
    url: https://example.test/feed
    header: {Authorization: [Bearer token1], Accept: [text/plain]}
    path: ../../private.yaml
    PATH-IN-BUNDLE: another.yaml
  Local: {type: inline, payload: []}
rule-providers:
  Shared: {type: http, url: https://example.test/feed, behavior: domain, path: ../rules.yaml}
`

func TestConcordProviderCacheScope(t *testing.T) {
	const profileID = "a22c6ce9-aa65-4091-b252-1c487923cb70"
	read := func(t *testing.T, text, id, mode string) concordProfile {
		t.Helper()
		prepared, err := PrepareConcordProfile(text, `{"concordProfileID":"`+id+`"}`, mode)
		if err != nil {
			t.Fatal(err)
		}
		var profile concordProfile
		if err := yaml.Unmarshal([]byte(prepared), &profile); err != nil {
			t.Fatal(err)
		}
		return profile
	}
	original := read(t, concordCacheProfile, profileID, "rule")
	proxy := original.Providers["Shared"]
	rules := original.RuleProviders["Shared"]
	path, _ := proxy["path"].(string)
	for kind, value := range map[string]any{"proxy": path, "rule": rules["path"]} {
		got, _ := value.(string)
		want := regexp.MustCompile(`^providers/` + profileID + `/` + kind + `-[0-9a-f]{64}$`)
		if !want.MatchString(got) {
			t.Fatalf("unexpected %s cache path: %v", kind, value)
		}
	}
	if proxy["PATH-IN-BUNDLE"] != nil || original.Providers["Local"]["path"] != nil {
		t.Fatal("ignored cache paths survived preparation")
	}

	reordered := strings.Replace(concordCacheProfile, "Authorization: [Bearer token1], Accept: [text/plain]", "Accept: [text/plain], Authorization: [Bearer token1]", 1)
	if got := read(t, reordered, profileID, "global").Providers["Shared"]["path"]; got != path {
		t.Fatalf("cache changed after reordering headers or switching mode: %s", got)
	}
	otherProfile := read(t, concordCacheProfile, "legacy_Profile-1", "rule")
	if got, _ := otherProfile.Providers["Shared"]["path"].(string); !strings.HasPrefix(got, "providers/legacy_Profile-1/") || got == path {
		t.Fatalf("profile cache was reused: %s", got)
	}
	for _, test := range []struct {
		name, from, to, provider string
	}{
		{"changed authorization", "token1", "token2", "Shared"},
		{"changed URL", "/feed", "/other", "Shared"},
		{"changed name", "  Shared:", "  Renamed:", "Renamed"},
	} {
		t.Run(test.name, func(t *testing.T) {
			text := strings.Replace(concordCacheProfile, test.from, test.to, 1)
			if got := read(t, text, profileID, "rule").Providers[test.provider]["path"]; got == nil || got == path {
				t.Fatalf("provider cache was reused: %v", got)
			}
		})
	}
}

func TestConcordProviderCacheRejectsUnconfinedPaths(t *testing.T) {
	for _, options := range []string{
		`{"concordProfileID":"../../other"}`,
		`{"concordProfileID":"bad\\scope"}`,
		`{"concordProfileID":12}`,
	} {
		if _, err := PrepareConcordProfile(concordCacheProfile, options, "rule"); err != errNetwork {
			t.Fatalf("invalid cache scope produced %v", err)
		}
	}
	local := strings.Replace(concordCacheProfile, "type: http", "type: file", 1)
	if _, err := PrepareConcordProfile(local, `{"concordProfileID":"active-profile"}`, "rule"); err == nil {
		t.Fatal("local file provider can read runtime cache files")
	}
}
