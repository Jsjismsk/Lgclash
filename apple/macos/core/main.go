// lgclash-core hosts Mihomo with the listeners and controller owned by the Mac app.
package main

import (
	"compress/gzip"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"runtime/debug"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/metacubex/chi"
	"github.com/metacubex/http"
	"github.com/metacubex/mihomo/component/updater"
	"github.com/metacubex/mihomo/config"
	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/hub/executor"
	"github.com/metacubex/mihomo/hub/route"
	"github.com/metacubex/mihomo/log"
	"github.com/metacubex/mihomo/tunnel"
	"go.yaml.in/yaml/v3"
	mobilecore "liquidglassproxy/mobilecore"
)

const maxProfileSize = 4 << 20

type event struct {
	Kind    string `json:"kind"`
	Port    int    `json:"port,omitempty"`
	Version string `json:"version,omitempty"`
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
	showVersion := flag.Bool("version", false, "show Mihomo version")
	normalize := flag.Bool("normalize-profile", false, "convert a subscription from stdin into a Clash profile")
	flag.Parse()
	if info, ok := debug.ReadBuildInfo(); ok {
		for _, dep := range info.Deps {
			if dep.Path == "github.com/metacubex/mihomo" {
				C.Version = dep.Version
				break
			}
		}
	}
	if *showVersion {
		fmt.Println("Mihomo", C.Version)
		return
	}
	if *normalize {
		if err := normalizeProfile(); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	if err := run(*home, *assets, *port, *mode, *parent); err != nil {
		emit(event{Kind: "error", Message: err.Error()})
		os.Exit(1)
	}
}

func run(home, assets string, port int, mode string, parent int) error {
	secret := os.Getenv("LGCLASH_CONTROLLER_SECRET")
	if home == "" || len(secret) < 32 || port < 1024 || port > 65535 {
		return errors.New("invalid core launch arguments")
	}
	// Do not leave a listener behind if the UI process is force-quit.
	if parent > 0 {
		go exitWithParent(parent)
	}
	profile, err := readProfile()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(home, 0700); err != nil {
		return err
	}
	if assets != "" {
		for _, name := range []string{"GeoIP.dat", "GeoSite.dat", "Country.mmdb"} {
			if err := seedGeodata(filepath.Join(home, name), filepath.Join(assets, name+".gzip")); err != nil {
				return fmt.Errorf("无法安装内置分流数据库 %s: %w", name, err)
			}
		}
	}
	C.SetHomeDir(home)
	raw, err := config.UnmarshalRawConfig(profile)
	if err != nil {
		return err
	}
	if err := raw.Mode.UnmarshalText([]byte(mode)); err != nil {
		return err
	}
	if err := configureProviders("proxy", raw.ProxyProvider); err != nil {
		return err
	}
	if err := configureProviders("rule", raw.RuleProvider); err != nil {
		return err
	}
	raw.Port = 0
	raw.SocksPort = 0
	raw.RedirPort = 0
	raw.TProxyPort = 0
	raw.MixedPort = port
	raw.ShadowSocksConfig = ""
	raw.VmessConfig = ""
	raw.Authentication = nil
	raw.AllowLan = false
	raw.BindAddress = "127.0.0.1"
	raw.Listeners = nil
	raw.Tunnels = nil
	raw.Tun = config.RawTun{}
	raw.TuicServer = config.RawTuicServer{}
	raw.IPTables = config.RawIPTables{}
	raw.NTP.WriteToSystem = false
	raw.DNS.Listen = ""
	raw.ExternalController = ""
	raw.ExternalControllerTLS = ""
	raw.ExternalControllerUnix = ""
	raw.ExternalControllerPipe = ""
	raw.ExternalDohServer = ""
	raw.ExternalUI = ""
	raw.ExternalUIURL = ""
	raw.ExternalUIName = ""
	raw.Secret = ""

	subscription := log.Subscribe()
	defer log.UnSubscribe(subscription)
	go func() {
		const controllerMessage = "RESTful API listening at: "
		for line := range subscription {
			if endpoint, ok := strings.CutPrefix(line.Payload, controllerMessage); ok {
				if host, number, err := net.SplitHostPort(endpoint); err == nil && host == "127.0.0.1" {
					if controllerPort, err := strconv.Atoi(number); err == nil {
						emit(event{Kind: "ready", Port: controllerPort, Version: C.Version})
					}
				}
				continue
			}
			if line.LogLevel >= raw.LogLevel {
				emit(event{Kind: "log", Level: line.Type(), Message: line.Payload, Time: time.Now().UnixMilli()})
			}
		}
	}()

	cfg, err := config.ParseRawConfig(raw)
	if err != nil {
		return err
	}
	executor.ApplyConfig(cfg, true)
	defer executor.Shutdown()
	if executor.GetGeneral().MixedPort != port {
		return fmt.Errorf("cannot bind the local HTTP/SOCKS proxy to port %d", port)
	}
	if updater.GeoAutoUpdate() {
		updater.RegisterGeoUpdater()
	}
	route.SetEmbedMode(true)
	route.Register(func(router chi.Router) {
		router.Patch("/lgclash/mode", updateMode)
	})
	route.ReCreateServer(&route.Config{Addr: "127.0.0.1:0", Secret: secret})

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	defer signal.Stop(stop)
	<-stop
	return nil
}

func readProfile() ([]byte, error) {
	profile, err := io.ReadAll(io.LimitReader(os.Stdin, maxProfileSize+1))
	if err != nil || len(profile) == 0 || len(profile) > maxProfileSize {
		return nil, errors.New("could not read a profile within the 4 MiB size limit")
	}
	return profile, nil
}

func normalizeProfile() error {
	profile, err := readProfile()
	if err != nil {
		return err
	}
	normalized, err := mobilecore.NormalizeSubscription(string(profile))
	if err != nil {
		return err
	}
	if len(normalized) > maxProfileSize {
		return errors.New("subscription:too-large")
	}
	_, err = io.WriteString(os.Stdout, normalized)
	return err
}

func configureProviders(kind string, providers map[string]map[string]any) error {
	for name, entry := range providers {
		for key := range entry {
			if strings.EqualFold(key, "path") || strings.EqualFold(key, "path-in-bundle") {
				delete(entry, key)
			}
		}
		if entry["type"] == "inline" {
			continue
		}
		address, _ := entry["url"].(string)
		remote, err := url.Parse(address)
		if entry["type"] != "http" || err != nil || remote.Hostname() == "" ||
			(remote.Scheme != "https" && remote.Scheme != "http") || remote.User != nil {
			return errors.New("提供器需要 HTTP 或 HTTPS 链接，或使用内联数据。")
		}
		identity, err := yaml.Marshal(map[string]any{"name": name, "config": entry})
		if err != nil {
			return errors.New("无法读取代理或规则提供器。")
		}
		digest := sha256.Sum256(identity)
		entry["path"] = filepath.Join("providers", fmt.Sprintf("%s-%x", kind, digest))
		entry["size-limit"] = 16 << 20
	}
	return nil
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

func updateMode(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Mode string `json:"mode"`
	}
	var mode tunnel.TunnelMode
	if err := json.NewDecoder(io.LimitReader(r.Body, 256)).Decode(&input); err != nil ||
		mode.UnmarshalText([]byte(input.Mode)) != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	tunnel.SetMode(mode)
	w.WriteHeader(http.StatusNoContent)
}

func emit(value event) {
	encoded, err := json.Marshal(value)
	if err == nil {
		_, _ = os.Stdout.Write(append(encoded, '\n'))
	}
}

func exitWithParent(parent int) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for range ticker.C {
		if os.Getppid() != parent {
			os.Exit(0)
		}
	}
}
