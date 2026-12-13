package mobilecore

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"path"
	"regexp"

	"go.yaml.in/yaml/v3"
)

// Match IDs accepted by ProfileStore, including IDs restored from older backups.
var concordProfileID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,128}$`)

func scopeConcordProviderCaches(proxyProviders, ruleProviders map[string]map[string]any, options string) error {
	var scope struct {
		ProfileID string `json:"concordProfileID"`
	}
	if err := json.Unmarshal([]byte(options), &scope); err != nil {
		return errNetwork
	}
	if scope.ProfileID == "" {
		return nil
	}
	if !concordProfileID.MatchString(scope.ProfileID) {
		return errNetwork
	}

	for _, providers := range []struct {
		kind    string
		entries map[string]map[string]any
	}{
		{kind: "proxy", entries: proxyProviders},
		{kind: "rule", entries: ruleProviders},
	} {
		for name, config := range providers.entries {
			if config["type"] != "http" {
				continue
			}
			// The effective profile already strips subscribed cache paths.
			// Include headers with the URL so a credential change cannot
			// re-open a previous download from the same provider.
			identity, err := yaml.Marshal(struct {
				Name   string
				Config map[string]any
			}{Name: name, Config: config})
			if err != nil {
				return errProfile
			}
			digest := sha256.Sum256(identity)
			filename := providers.kind + "-" + hex.EncodeToString(digest[:])
			config["path"] = path.Join("providers", scope.ProfileID, filename)
		}
	}
	return nil
}
