// lgclash-core embeds Mihomo and isolates its process-wide state per session.
package main

import (
	"compress/gzip"
	"context"
	"crypto/sha256"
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
	"runtime/debug"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/metacubex/mihomo/component/dialer"
	"github.com/metacubex/mihomo/config"
	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/hub/executor"
	"github.com/metacubex/mihomo/listener"
	"github.com/metacubex/mihomo/log"
	"github.com/metacubex/mihomo/tunnel"
	"github.com/sirupsen/logrus"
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

func init() {
	// Importing the shared normalizer installs Android's VPN socket hook.
	// Desktop Mihomo must be free to bind sockets to the physical interface.
	dialer.DefaultSocketHook = nil
	logrus.SetOutput(io.Discard)
	if info, ok := debug.ReadBuildInfo(); ok {
		for _, dep := range info.Deps {
			if dep.Path == "github.com/metacubex/mihomo" {
				C.Version = dep.Version
				break
			}
		}
	}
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
	showVersion := flag.Bool("version", false, "show the linked Mihomo version")
	normalizeProfile := flag.Bool("normalize-profile", false, "normalize and validate a subscription read from stdin")
	subscription := flag.Bool("subscription", false, "require an outbound or provider for a downloaded subscription")
	charset := flag.String("charset", "", "subscription response charset when not UTF-8")
	mergeProfile := flag.Bool("merge-profile", false, "merge overrides and validate the configuration read from stdin")
	flag.Parse()
	validationMode := *normalizeProfile || *mergeProfile

	if *showVersion {
		fmt.Println("Mihomo", C.Version)
		return
	}
	defer func() {
		if recover() != nil {
			fail(errValidation, validationMode)
		}
	}()
	var err error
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
		err = runNormalize(*assets, input, importOptions{
			ageKey: os.Getenv("LGCLASH_SUBSCRIPTION_AGE_KEY"), charset: *charset, subscription: *subscription,
		})
	} else {
		err = run(*home, *assets, *port, *mode, *parent, input, *tun, *externalFakeIP, *probeOnly)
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

func runNormalize(assets string, input []byte, options importOptions) error {
	home, err := os.MkdirTemp("", "lgclash-validate-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(home)
	if err := initializeHome(home, assets); err != nil {
		return err
	}
	prepared, err := normalize(input, options)
	if err != nil {
		return err
	}
	_, err = os.Stdout.Write(prepared)
	return err
}

func initializeHome(home, assets string) error {
	if !filepath.IsAbs(home) || os.MkdirAll(home, 0700) != nil {
		return errors.New("配置目录不可用。")
	}
	C.SetHomeDir(home)
	if assets != "" {
		for _, name := range []string{"GeoSite.dat", "Country.mmdb", "GeoIP.dat"} {
			if err := seedGeodata(filepath.Join(home, name), filepath.Join(assets, name+".gzip")); err != nil {
				return fmt.Errorf("无法安装内置分流数据库 %s", name)
			}
		}
	}
	return nil
}

func run(home, assets string, port int, mode string, parent int, input []byte, tun, externalFakeIP, probeOnly bool) error {
	secret := os.Getenv("LGCLASH_CONTROLLER_SECRET")
	if (mode != "direct" && mode != "global" && mode != "rule") || len(secret) < 32 || (!probeOnly && (home == "" || port < 1024 || port > 65535)) {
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
	if err := initializeHome(home, assets); err != nil {
		return err
	}
	cfg, err := parseRuntime(prepared)
	if err != nil {
		return err
	}
	var routes profileRoutes
	if root.Decode(&routes) != nil {
		return errProfile
	}
	plan := planRoutes(root, os.Getenv("LGCLASH_SELECTION_FILE"))
	// Apply known local choices before opening inbounds. Retry after provider
	// initialization for nodes that only become available on first download.
	for group, name := range plan.picks {
		setSelection(cfg.Proxies[group], name)
	}
	var selectors *selectorSet
	if !probeOnly {
		selectors = watchSelectors(cfg.Proxies)
	}
	logs := log.Subscribe()
	defer log.UnSubscribe(logs)
	go func() {
		for line := range logs {
			if line.LogLevel < log.INFO || strings.Contains(line.Payload, "://") {
				continue
			}
			emit(event{Kind: "log", Level: line.Type(), Message: line.Payload, Time: time.Now().UnixMilli()})
		}
	}()
	var lost <-chan struct{}
	if tun {
		lease, err := requestTUN(stop, &cfg.General.Tun)
		if err != nil {
			return err
		}
		defer lease.Close()
		done := make(chan struct{})
		lost = done
		go func() { _, _ = io.Copy(io.Discard, lease); close(done) }()
	}
	defer executor.Shutdown()
	executor.ApplyConfig(cfg, true)
	if !probeOnly {
		if err := checkOutbounds(routes); err != nil {
			return err
		}
		if listener.GetPorts().MixedPort != port {
			return fmt.Errorf("无法绑定本地 HTTP / SOCKS 端口 %d。", port)
		}
		if tun && !listener.GetTunConf().Enable {
			return errors.New("Mihomo 未能创建 TUN 网卡或设置系统路由。请检查管理员权限以及其他 VPN。")
		}
		if err := checkMixedProxy(stop, port); err != nil {
			return err
		}
	} else if listener.GetPorts().MixedPort != 0 || listener.GetTunConf().Enable {
		return errors.New("离线测速不能启动代理监听或虚拟网卡。")
	}
	for group, name := range plan.picks {
		selectProxy(group, name)
	}
	controller, closeController, err := startController(secret, selectors, routes)
	if err != nil {
		return err
	}
	defer closeController()
	if err := waitForController(stop, controller, secret); err != nil {
		return err
	}
	ready := event{Kind: "ready", Port: controller, Version: C.Version, TUN: tun}
	if !probeOnly {
		if parent > 0 && plan.shouldProbe(mode) && !selectReachable(stop, plan, cfg.Proxies, C.DefaultTestURL) {
			ready.Message = "候选节点均未通过连通性测试，请到代理页手动选择其他节点。"
		}
		selectors.activate(plan.autoGroup, os.Getenv("LGCLASH_FAILOVER_GROUP"))
		if err := stop.Err(); err != nil {
			return err
		}
		staged, remove, err := fileInHome(home, prepared)
		if err != nil {
			return err
		}
		defer remove()
		// Initializing providers and probing candidates may outlive the TUN
		// lease. Don't publish that configuration as a working connection.
		select {
		case <-lost:
			return errors.New("TUN 服务连接已断开。")
		case <-stop.Done():
			return stop.Err()
		default:
		}
		if err := os.Rename(staged, filepath.Join(home, "config.yaml")); err != nil {
			return err
		}
		emit(event{Kind: "log", Level: "info", Time: time.Now().UnixMilli(), Message: fmt.Sprintf("Mihomo %s · SHA-256 %x · proxies=%d groups=%d rules=%d mixed=%d tun=%t", C.Version, sha256.Sum256(prepared), len(routes.Proxies), len(routes.Groups), len(tunnel.Rules()), port, tun)})
	}
	emit(ready)
	select {
	case <-lost:
		return errors.New("TUN 服务连接已断开。")
	case <-stop.Done():
		return nil
	}
}

func parseRuntime(data []byte) (cfg *config.Config, err error) {
	defer func() {
		if recover() != nil {
			cfg, err = nil, errValidation
		}
	}()
	raw, err := config.UnmarshalRawConfig(data)
	if err != nil {
		return nil, errValidation
	}
	raw.Profile = config.RawProfile{}
	raw.LogLevel = log.SILENT
	cfg, err = config.ParseRawConfig(raw)
	if err != nil {
		return nil, errValidation
	}
	return cfg, nil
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
			return errors.New("Mihomo 本地控制器启动超时。")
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
