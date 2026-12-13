package mobilecore

import "testing"

func TestRealityShortIDPreservedDuringValidation(t *testing.T) {
	const body = `proxies:
  - name: reality-test
    type: vless
    server: 192.0.2.10
    port: 443
    uuid: 4d7d529c-6411-4ba0-9927-4c28ef9d6142
    tls: true
    servername: example.invalid
    reality-opts:
      public-key: ERERERERERERERERERERERERERERERERERERERERERE
      short-id: 00001234
rules: ["MATCH,reality-test"]
`
	raw, err := sanitized(body)
	if err != nil {
		t.Fatal(err)
	}
	id := raw.Proxy[0]["reality-opts"].(map[string]any)["short-id"]
	if id != "00001234" {
		t.Fatalf("short ID: want 00001234, got %v", id)
	}
	if _, err := Validate(body, t.TempDir()); err != nil {
		t.Fatalf("REALITY profile did not validate: %v", err)
	}
}
