// lgclash-core launches the packaged Concord process and translates native
// host events for the Mac application.
package main

import (
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"syscall"
	"time"
)

const maxProfileSize = 4 << 20

type event struct {
	Kind    string `json:"kind"`
	Port    int    `json:"port,omitempty"`
	Version string `json:"version,omitempty"`
	TUN     bool   `json:"tun,omitempty"`
	Level   string `json:"level,omitempty"`
	Message string `json:"message,omitempty"`
	Time    int64  `json:"time,omitempty"`
}

func main() {
	home := flag.String("home", "", "private runtime directory")
	assets := flag.String("geo-assets", "", "bundled compressed geodata directory")
	port := flag.Int("port", 7897, "localhost HTTP and SOCKS port")
	mode := flag.String("mode", "rule", "proxy mode")
	parent := flag.Int("parent", 0, "parent application process ID")
	tun := flag.Bool("tun", false, "start session-scoped macOS TUN routing")
	probeOnly := flag.Bool("probe-only", false, "load outbounds for delay tests without starting the engine")
	externalFakeIP := flag.Bool("external-fake-ip", false, "another tunnel owns the fake IP range")
	showVersion := flag.Bool("version", false, "show the packaged Concord version")
	normalizeProfile := flag.Bool("normalize-profile", false, "normalize and validate a subscription read from stdin")
	subscription := flag.Bool("subscription", false, "require an outbound or provider for a downloaded subscription")
	charset := flag.String("charset", "", "subscription response charset when not UTF-8")
	mergeProfile := flag.Bool("merge-profile", false, "merge overrides and validate the configuration read from stdin")
	flag.Parse()
	validationMode := *normalizeProfile || *mergeProfile

	self, err := os.Executable()
	if err != nil {
		fail(err, validationMode)
	}
	binary := filepath.Join(filepath.Dir(self), "concord")
	if *showVersion {
		rpc, err := openConcord(binary)
		if err != nil {
			fail(err, validationMode)
		}
		defer rpc.close()
		temporary, err := os.MkdirTemp("", "lgclash-version-")
		if err != nil {
			fail(err, validationMode)
		}
		defer os.RemoveAll(temporary)
		version, err := rpc.initialize(temporary)
		if err != nil {
			fail(err, validationMode)
		}
		fmt.Println("Concord", version)
		return
	}

	var input []byte
	if *mergeProfile {
		input, err = mergeOverrideInput(os.Stdin)
	} else {
		input, err = readProfile()
	}
	if err != nil {
		fail(err, validationMode)
	}
	if validationMode {
		err = runNormalize(binary, input, importOptions{
			ageKey: os.Getenv("LGCLASH_SUBSCRIPTION_AGE_KEY"), charset: *charset, subscription: *subscription,
		})
	} else {
		err = run(binary, *home, *assets, *port, *mode, *parent, input, *tun, *externalFakeIP, *probeOnly)
	}
	if err != nil {
		fail(err, validationMode)
	}
}

func fail(err error, normalize bool) {
	if normalize {
		fmt.Fprintln(os.Stderr, err)
	} else {
		emit(event{Kind: "error", Message: err.Error()})
	}
	os.Exit(1)
}

func runNormalize(binary string, input []byte, options importOptions) error {
	home, err := os.MkdirTemp("", "lgclash-validate-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(home)
	rpc, err := openConcord(binary)
	if err != nil {
		return errors.New("无法启动 Concord 配置校验。")
	}
	defer rpc.close()
	if _, err := rpc.initialize(home); err != nil {
		return errors.New("无法初始化 Concord 配置校验。")
	}
	prepared, err := normalize(rpc, input, home, options)
	if err != nil {
		return err
	}
	_, err = os.Stdout.Write(prepared)
	return err
}

func run(binary, home, assets string, port int, mode string, parent int, input []byte, tun, externalFakeIP, probeOnly bool) error {
	secret := os.Getenv("LGCLASH_CONTROLLER_SECRET")
	if len(secret) < 32 || (!probeOnly && (home == "" || port < 1024 || port > 65535)) {
		return errors.New("代理启动参数无效。")
	}
	stop, cancel := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer cancel()
	if parent > 0 {
		go monitorParent(stop, cancel, parent)
	}

	root, err := parseProfile(input)
	if err != nil {
		return err
	}
	addDefaultRouting(root)
	if probeOnly {
		// Isolate ephemeral tests from the active configuration and its cache.
		home, err = os.MkdirTemp("", "lgclash-probes-")
		if err != nil {
			return err
		}
		defer os.RemoveAll(home)
		port, mode, tun = 0, "rule", false
		// A resolver policy may use the bundled GeoSite or GeoIP database.
		if field(root, "dns") == nil {
			assets = ""
		}
	}
	if !tun && externalFakeIP {
		avoidFakeIPCollision(root)
	}
	prepared, err := prepareProfile(root, port, mode)
	if err != nil {
		return err
	}
	if tun {
		prepared, err = enableTUN(prepared, root)
		if err != nil {
			return err
		}
	}
	if err := os.MkdirAll(home, 0700); err != nil {
		return err
	}
	if assets != "" {
		for _, name := range []string{"GeoSite.dat", "Country.mmdb"} {
			if err := seedGeodata(filepath.Join(home, name), filepath.Join(assets, name+".gzip")); err != nil {
				return fmt.Errorf("无法安装内置分流数据库 %s: %w", name, err)
			}
		}
	}
	staged, remove, err := fileInHome(home, prepared)
	if err != nil {
		return err
	}
	defer remove()
	if err := os.Rename(staged, filepath.Join(home, "config.yaml")); err != nil {
		return err
	}

	rpc, err := openConcordSession(stop, binary, tun)
	if err != nil {
		if tun {
			return err
		}
		return errors.New("无法打开 Concord 内核。")
	}
	defer rpc.close()
	closed := make(chan struct{})
	defer close(closed)
	// An interrupted startup must also release a blocked Concord call.
	go func() {
		select {
		case <-stop.Done():
			_ = rpc.conn.Close()
		case <-closed:
		}
	}()
	version, err := rpc.initialize(home)
	if err != nil {
		return err
	}
	if tun && !rpc.privileged {
		return errors.New("Concord 没有获得创建 TUN 网卡所需的权限。")
	}
	var logs struct {
		Sub uint64 `json:"sub"`
	}
	if err := rpc.call("log.watch", map[string]any{"level": "info", "credit": 1}, &logs); err != nil {
		return err
	}
	rpc.logs = logs.Sub

	plan := planRoutes(root, os.Getenv("LGCLASH_SELECTION_FILE"))
	controller, err := rpc.applyController(plan, secret)
	if err != nil {
		return err
	}
	// config.apply makes the authenticated loopback controller available.
	// Only a real connection should start listeners, TUN or automatic selection.
	if !probeOnly {
		if err := startEngine(rpc, port, tun); err != nil {
			return err
		}
	}
	if err := waitForController(stop, controller, secret); err != nil {
		return err
	}
	ready := event{Kind: "ready", Port: controller, Version: version, TUN: tun}
	if !probeOnly {
		if err := checkMixedProxy(stop, port); err != nil {
			return err
		}
		if parent > 0 && plan.shouldProbe(mode) {
			found, err := rpc.selectReachable(plan, "https://www.gstatic.com/generate_204")
			if err != nil {
				return err
			}
			if !found {
				ready.Message = "候选节点均未通过连通性测试，请到代理页手动选择其他节点。"
			}
		}
	}
	emit(ready)

	for {
		message, err := rpc.read()
		if err != nil {
			if stop.Err() != nil {
				return nil
			}
			return errors.New("Concord 内核连接断开。")
		}
		if err := rpc.receive(message); err != nil {
			return err
		}
	}
}

func (rpc *concordRPC) applyController(plan routePlan, secret string) (int, error) {
	reservation, err := net.ListenTCP("tcp4", &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		return 0, err
	}
	controller := reservation.Addr().(*net.TCPAddr).Port
	_ = reservation.Close()
	if err := rpc.call("config.apply", map[string]any{
		"selection": plan.picks,
		"host": map[string]any{
			"externalController": net.JoinHostPort("127.0.0.1", strconv.Itoa(controller)),
			"secret":             secret,
			"externalControllerCors": map[string]any{
				"allowOrigins": []string{}, "allowPrivateNetwork": false,
			},
		},
	}, nil); err != nil {
		return 0, errors.New("Concord 无法应用当前配置，请检查节点、规则和数据文件。")
	}
	return controller, nil
}

func startEngine(rpc *concordRPC, port int, tun bool) error {
	if err := rpc.call("engine.start", map[string]any{}, nil); err != nil {
		return err
	}
	var state struct {
		Snapshot struct {
			State  string `json:"state"`
			Faults []struct {
				Service string `json:"service"`
			} `json:"faults"`
		} `json:"snapshot"`
	}
	if err := rpc.call("engine.state", map[string]any{"credit": 0}, &state); err != nil {
		return err
	}
	if state.Snapshot.State != "running" {
		return errors.New("Concord 内核没有进入运行状态。")
	}
	for _, fault := range state.Snapshot.Faults {
		if fault.Service == "mixed" {
			return fmt.Errorf("无法绑定本地 HTTP / SOCKS 端口 %d。", port)
		}
		if tun && fault.Service == "tun" {
			return errors.New("Concord 未能创建 TUN 网卡或设置系统路由。请检查管理员权限以及其他 VPN。")
		}
	}
	return nil
}

func readProfile() ([]byte, error) {
	profile, err := io.ReadAll(io.LimitReader(os.Stdin, maxProfileSize+1))
	if err != nil || len(profile) == 0 || len(profile) > maxProfileSize {
		return nil, errors.New("配置为空或超出 4 MiB 大小限制。")
	}
	return profile, nil
}

func waitForController(ctx context.Context, port int, secret string) error {
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	client := &http.Client{
		Transport: &http.Transport{DisableKeepAlives: true},
		Timeout:   500 * time.Millisecond,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	for {
		request, err := http.NewRequestWithContext(ctx, http.MethodGet,
			"http://"+net.JoinHostPort("127.0.0.1", strconv.Itoa(port))+"/version", nil)
		if err != nil {
			return err
		}
		request.Header.Set("Authorization", "Bearer "+secret)
		if response, err := client.Do(request); err == nil {
			_ = response.Body.Close()
			if response.StatusCode == http.StatusOK {
				return nil
			}
		}
		select {
		case <-ctx.Done():
			return errors.New("Concord 本地控制器启动超时。")
		case <-time.After(50 * time.Millisecond):
		}
	}
}

func seedGeodata(destination, source string) error {
	if _, err := os.Lstat(destination); err == nil {
		return nil
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	input, err := os.Open(source)
	if err != nil {
		return err
	}
	defer input.Close()
	compressed, err := gzip.NewReader(input)
	if err != nil {
		return err
	}
	defer compressed.Close()
	staged, err := os.CreateTemp(filepath.Dir(destination), ".geodata-*")
	if err != nil {
		return err
	}
	defer os.Remove(staged.Name())
	written, copyErr := io.Copy(staged, io.LimitReader(compressed, (64<<20)+1))
	closeErr := staged.Close()
	if copyErr != nil || closeErr != nil {
		return errors.Join(copyErr, closeErr)
	}
	if written == 0 || written > 64<<20 {
		return errors.New("内置分流数据库大小无效")
	}
	if err := os.Link(staged.Name(), destination); err != nil && !errors.Is(err, os.ErrExist) {
		return err
	}
	return nil
}

func emit(value event) {
	encoded, err := json.Marshal(value)
	if err == nil {
		_, _ = os.Stdout.Write(append(encoded, '\n'))
	}
}

func monitorParent(ctx context.Context, cancel context.CancelFunc, parent int) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if os.Getppid() != parent {
				cancel()
				return
			}
		}
	}
}

// A reachable controller does not imply a working data port. Require a
// SOCKS5 negotiation on the exact listener before changing macOS settings.
func checkMixedProxy(ctx context.Context, port int) error {
	failure := fmt.Errorf("本地代理端口 %d 未通过 SOCKS 握手，请检查端口冲突。", port)
	dialer := net.Dialer{Timeout: 2 * time.Second}
	conn, err := dialer.DialContext(ctx, "tcp4", net.JoinHostPort("127.0.0.1", strconv.Itoa(port)))
	if err != nil {
		return failure
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(2 * time.Second))
	if _, err = conn.Write([]byte{5, 1, 0}); err != nil {
		return failure
	}
	var greeting [2]byte
	if _, err = io.ReadFull(conn, greeting[:]); err != nil || greeting != [2]byte{5, 0} {
		return failure
	}
	return nil
}
