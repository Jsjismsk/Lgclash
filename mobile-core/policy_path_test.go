package mobilecore

import (
	"strings"
	"testing"
)

func TestPathNamesWithoutServerSecrets(t *testing.T) {
	const p = `proxies:
 - {name: Entry, type: socks5, server: private.invalid, port: 8400}
 - {name: Exit, type: socks5, server: secret.invalid, port: 8501, username: demo, password: never-share, dialer-proxy: Entry}
proxy-groups: [{name: Route, type: select, proxies: [Exit]}]
rules: ["MATCH,Route"]
`
	got, err := Validate(p, t.TempDir())
	if err != nil || !strings.Contains(got, `"Exit":"Entry"`) || !strings.Contains(got, `"Entry":"Socks5"`) || strings.Contains(got, "invalid") || strings.Contains(got, "never-share") {
		t.Fatal("invalid route descriptor", err)
	}
}
