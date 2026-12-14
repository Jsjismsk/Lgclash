package main

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"go.yaml.in/yaml/v3"
)

func TestMixedProxyGreeting(t *testing.T) {
	for _, reply := range [][]byte{{5, 0}, {5, 255}, {4, 0}, {}} {
		listener, err := net.Listen("tcp4", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		go func() {
			c, err := listener.Accept()
			if err != nil {
				return
			}
			defer c.Close()
			_ = c.SetDeadline(time.Now().Add(time.Second))
			var hello [3]byte
			if _, err := io.ReadFull(c, hello[:]); err == nil && hello == [3]byte{5, 1, 0} {
				_, _ = c.Write(reply)
			}
		}()
		err = checkMixedProxy(context.Background(), listener.Addr().(*net.TCPAddr).Port)
		listener.Close()
		if (err == nil) != (len(reply) == 2 && reply[0] == 5 && reply[1] == 0) {
			t.Fatalf("reply %v: %v", reply, err)
		}
	}
}

func TestTunnelSettings(t *testing.T) {
	root, err := parseProfile([]byte(selectorFixture + "tun: {mtu: 1380}\n"))
	if err != nil {
		t.Fatal(err)
	}
	prepared, err := enableTUN([]byte("{}"), root)
	if err != nil {
		t.Fatal(err)
	}
	var config map[string]map[string]any
	if err := yaml.Unmarshal(prepared, &config); err != nil {
		t.Fatal(err)
	}
	if config["tun"]["mtu"] != 1380 || config["dns"]["enable"] != true || config["dns"]["enhanced-mode"] != "fake-ip" {
		t.Fatal(config)
	}
	prepared, err = enableTUN([]byte("dns: {enable: false, enhanced-mode: normal}"), root)
	if err != nil {
		t.Fatal(err)
	}
	if err := yaml.Unmarshal(prepared, &config); err != nil || config["dns"]["enable"] != false || config["dns"]["enhanced-mode"] != "normal" {
		t.Fatal(config, err)
	}
	setField(root, "dns", map[string]any{"enhanced-mode": "fake-ip", "nameserver": []string{"system"}})
	avoidFakeIPCollision(root)
	dns := field(root, "dns")
	if field(dns, "enhanced-mode").Value != "redir-host" || field(dns, "nameserver").Content[0].Value != "system" {
		t.Fatal("external fake DNS not isolated")
	}
}

func TestProbePolicy(t *testing.T) {
	root, err := parseProfile([]byte(selectorFixture))
	if err != nil {
		t.Fatal(err)
	}
	plan := planRoutes(root, "")
	if !plan.shouldProbe("global") || !plan.shouldProbe("rule") || plan.shouldProbe("direct") {
		t.Fatal(plan)
	}
	path := filepath.Join(t.TempDir(), "selection.json")
	if err := os.WriteFile(path, []byte(`{"Route":"DIRECT","GLOBAL":"B"}`), 0600); err != nil {
		t.Fatal(err)
	}
	plan = planRoutes(root, path)
	if plan.shouldProbe("global") || plan.shouldProbe("rule") {
		t.Fatal("manual choice must not be probed or replaced")
	}
}

// Optional integration checks against the packaged core. Both the failed
// outbound and the successful HTTP 204 server are loopback-only fixtures.
func concordFixture(t *testing.T) (*concordRPC, string, *yaml.Node) {
	t.Helper()
	bin := os.Getenv("LGCLASH_TEST_CONCORD")
	if bin == "" {
		t.Skip("set LGCLASH_TEST_CONCORD to the bundled concord executable")
	}
	server, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { server.Close() })
	go func() {
		c, err := server.Accept()
		if err != nil {
			return
		}
		defer c.Close()
		_ = c.SetDeadline(time.Now().Add(4 * time.Second))
		in := bufio.NewReader(c)
		// A SOCKS5 greeting followed by a connect to the numeric loopback URL.
		hello := make([]byte, 2)
		if _, err := io.ReadFull(in, hello); err != nil {
			return
		}
		_, _ = io.CopyN(io.Discard, in, int64(hello[1]))
		_, _ = c.Write([]byte{5, 0})
		_, _ = io.CopyN(io.Discard, in, 10)
		_, _ = c.Write([]byte{5, 0, 0, 1, 127, 0, 0, 1, 0, 80})
		for {
			line, err := in.ReadString('\n')
			if err != nil {
				return
			}
			if line == "\r\n" {
				break
			}
		}
		_, _ = io.WriteString(c, "HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n")
	}()
	home := t.TempDir()
	profile := strings.Replace(selectorFixture, "18082", fmt.Sprint(server.Addr().(*net.TCPAddr).Port), 1)
	profile = strings.Replace(profile, "18081", "1", 1)
	root, err := parseProfile([]byte(profile))
	if err != nil {
		t.Fatal(err)
	}
	rpc, err := openConcord(bin)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(rpc.close)
	if _, err = rpc.initialize(home); err != nil {
		t.Fatal(err)
	}
	return rpc, home, root
}

func TestConcordOfflineDelay(t *testing.T) {
	rpc, home, root := concordFixture(t)
	setField(root, "proxy-providers", map[string]any{
		"remote": map[string]any{"type": "http", "url": "https://unused.invalid/nodes"},
	})
	prepared, err := prepareProfile(root, 0, "rule")
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(home, "config.yaml"), prepared, 0600); err != nil {
		t.Fatal(err)
	}
	secret := strings.Repeat("a", 32)
	port, err := rpc.applyController(planRoutes(root, ""), secret)
	if err != nil {
		t.Fatal(err)
	}
	if err = waitForController(t.Context(), port, secret); err != nil {
		t.Fatal(err)
	}
	path := fmt.Sprintf("http://127.0.0.1:%d/proxies/B/delay?timeout=3000&url=http://127.0.0.1/generate_204", port)
	request, err := http.NewRequestWithContext(t.Context(), "GET", path, nil)
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Authorization", "Bearer "+secret)
	client := http.Client{Timeout: 5 * time.Second, Transport: &http.Transport{DisableKeepAlives: true}}
	response, err := client.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	var result struct{ Delay int }
	if err := json.NewDecoder(response.Body).Decode(&result); err != nil || result.Delay <= 0 {
		t.Fatalf("delay without engine.start: %s %+v %v", response.Status, result, err)
	}
}

func TestConcordAutomaticSelection(t *testing.T) {
	rpc, home, root := concordFixture(t)
	profile, err := yaml.Marshal(root)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(home, "config.yaml"), profile, 0600); err != nil {
		t.Fatal(err)
	}
	plan := planRoutes(root, "")
	if err = rpc.call("config.apply", map[string]any{"selection": plan.picks}, nil); err != nil {
		t.Fatal(err)
	}
	ok, err := rpc.selectReachable(plan, "http://127.0.0.1/generate_204")
	if err != nil || !ok {
		t.Fatalf("no available node: %v", err)
	}
	var view struct{ Groups []struct{ Name, Now string } }
	if err = rpc.call("proxy.groups", struct{}{}, &view); err != nil {
		t.Fatal(err)
	}
	for _, g := range view.Groups {
		if g.Name == "Route" && g.Now == "B" {
			return
		}
	}
	t.Fatal("did not switch from failed node to B", view)
}
