// Package mobilecore binds a single Mihomo runtime to Android's VpnService.
package mobilecore

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"

	"github.com/metacubex/mihomo/adapter/outboundgroup"
	"github.com/metacubex/mihomo/component/dialer"
	"github.com/metacubex/mihomo/component/resolver"
	"github.com/metacubex/mihomo/component/trie"
	C "github.com/metacubex/mihomo/constant"
	P "github.com/metacubex/mihomo/constant/provider"
	"github.com/metacubex/mihomo/hub/executor"
	"github.com/metacubex/mihomo/log"
	"github.com/metacubex/mihomo/tunnel"
	"github.com/metacubex/mihomo/tunnel/statistic"
)

// Protector lets Android exempt outbound sockets from the VPN before connect.
type Protector interface {
	Protect(fd int64) bool
}

var (
	mu         sync.Mutex // Mihomo configuration, routing and home are process-wide.
	active     *parsedProfile
	device     *vpnDevice
	guard      atomic.Pointer[Protector]
	errRunning = errors.New("请先断开当前连接")
	errStopped = errors.New("代理尚未启动")
	errMode    = errors.New("不支持的代理模式")
	errProfile = errors.New("无法解析 Mihomo 配置，请检查节点、规则和所需资源")
)

func init() {
	// The VPN installs its own IPv6 route after validation. Host interface
	// discovery can be restricted or IPv4-only while a proxy still supports IPv6.
	if runtime.GOOS == "android" {
		_ = os.Setenv("SKIP_SYSTEM_IPV6_CHECK", "true")
	}
	log.SetLevel(log.SILENT)
	// Install once. Mihomo calls this concurrently from its own dialers.
	dialer.DefaultSocketHook = protectSocket
}

func protectSocket(_, _ string, conn syscall.RawConn) error {
	p := guard.Load()
	if p == nil { // Validation before VPN startup may fetch Mihomo's GeoIP files.
		return nil
	}
	ok := false
	if err := conn.Control(func(fd uintptr) { ok = (*p).Protect(int64(fd)) }); err != nil {
		return err
	}
	if !ok {
		return errors.New("无法保护代理连接")
	}
	return nil
}

// Validate parses the profile without starting listeners or provider updaters.
func Validate(yaml, home string) (string, error) {
	return validate(yaml, home, networkOptions{})
}

// ValidateNetwork checks the complete merged profile before an edit is committed.
func ValidateNetwork(yaml, home, options string) (string, error) {
	o, err := readOptions(options)
	if err != nil {
		return "", err
	}
	return validate(yaml, home, o)
}

func validate(yaml, home string, opts networkOptions) (string, error) {
	mu.Lock()
	defer mu.Unlock()
	if active != nil {
		return "", errRunning
	}
	cancelDelayLocked()
	cfg, err := parseWithNetwork(yaml, home, opts)
	if err != nil {
		return "", err
	}
	defer release(cfg)
	return cfg.groupsJSON(), nil
}

// Start borrows the VpnService descriptor. The caller retains ownership.
func Start(yaml, home string, fd int64, protector Protector, mode string) (err error) {
	return StartWithSelections(yaml, home, fd, protector, mode, "")
}

// StartWithSelections restores selected nodes after providers have loaded
// and before a TUN or HTTP proxy is allowed to handle the first request.
func StartWithSelections(yaml, home string, fd int64, protector Protector, mode, selections string) (err error) {
	mu.Lock()
	defer mu.Unlock()
	if active != nil {
		return errRunning
	}
	m, ok := tunnel.ModeMapping[mode]
	if !ok {
		return errMode
	}
	if fd < 0 || fd > 1<<31-1 || protector == nil {
		return errors.New("VPN 接口不可用")
	}
	var saved map[string]string
	if selections != "" && json.Unmarshal([]byte(selections), &saved) != nil {
		return errors.New("无法读取已选节点")
	}
	reserved := systemProxy != nil
	if err := reserveProxyLocked(); err != nil {
		return err
	}
	cancelDelayLocked()
	guard.Store(&protector)
	defer func() {
		if recover() != nil {
			err = errors.New("初始化 Mihomo 失败")
		}
		if err != nil {
			stopLocked(reserved)
		}
	}()

	cfg, err := prepareProfile(yaml, home, network, true)
	if err != nil {
		return err
	}
	cfg.General.Mode = m
	active = cfg
	executor.ApplyConfig(cfg.Config, true)
	// ApplyConfig only logs failed provider downloads. A fallback to DIRECT
	// for an empty provider would silently bypass the intended policy.
	for _, p := range cfg.Providers {
		if p.VehicleType() != P.Compatible && p.Count() == 0 {
			return errors.New("节点提供器为空或下载失败")
		}
	}
	for _, p := range cfg.RuleProviders {
		if p.Count() == 0 {
			return errors.New("规则提供器为空或下载失败")
		}
	}
	for group, name := range saved {
		if proxy := cfg.Proxies[group]; proxy != nil {
			if selector, ok := proxy.Adapter().(*outboundgroup.Selector); ok && !selector.Hidden() {
				// A refresh can have removed the selected node. In that case
				// keep the new profile's default instead of a stale selection.
				_ = selector.Set(name)
			}
		}
	}
	statistic.DefaultManager.ResetStatistic()
	resetHistory(true)
	if resolver.DefaultService != nil {
		if !cfg.General.IPv6 || !cfg.DNS.IPv6 {
			resolver.DefaultService = ipv4AnswersOnly{resolver.DefaultService}
		}
		resolver.DefaultService = requestDNS{resolver.DefaultService}
		if err = startDNSListener(network.listenAddress(), resolver.DefaultService); err != nil {
			return err
		}
	}
	if network.TunEnabled {
		device, err = openDevice(int(fd), cfg.General.IPv6, int(cfg.General.Tun.MTU), cfg.DNS.Enable, network)
		if err != nil {
			return errors.New("无法启动 VPN 网络接口")
		}
	}
	BeginTrafficWindow()
	if systemProxy != nil {
		systemProxy.workers.Go(systemProxy.serve)
	}
	return nil
}

// Stop is idempotent, including after a failed Start.
func Stop() {
	mu.Lock()
	defer mu.Unlock()
	stopLocked(false)
}

func stopLocked(keepReservation bool) {
	EndTrafficWindow()
	stopDNSListener()
	resetHistory(false)
	cancelDelayLocked()
	defer guard.Store(nil)
	if active != nil {
		tunnel.OnSuspend()
		if device != nil {
			device.close()
			device = nil
		}
		statistic.DefaultManager.Range(func(t statistic.Tracker) bool {
			_ = t.Close()
			return true
		})
	}
	CloseSharing()
	if systemProxy != nil && !keepReservation {
		// A half-closed CONNECT can still be awaiting a remote reply. Drain
		// handlers after closing the outbound trackers, before releasing Mihomo.
		systemProxy.close()
		systemProxy = nil
	}
	if active == nil {
		return
	}
	executor.Shutdown()
	resolver.ResetConnection()
	resolver.ClearCache()
	// Do not use a removed profile's DNS policy, hosts, or fake IP mappings
	// during the next import. Mihomo otherwise reuses its last enhancer.
	resolver.DefaultResolver = nil
	resolver.DefaultHostMapper = nil
	resolver.DefaultService = nil
	resolver.ProxyServerHostResolver = nil
	resolver.DirectHostResolver = nil
	resolver.DefaultHosts = resolver.NewHosts(trie.New[resolver.HostValue]())
	tunnel.UpdateRules(nil, nil, nil)
	tunnel.UpdateProxies(nil, nil)
	release(active)
	active = nil
	statistic.DefaultManager.ResetStatistic()
}

func release(cfg *parsedProfile) {
	for _, p := range cfg.Providers {
		if closer, ok := p.(io.Closer); ok {
			_ = closer.Close()
		}
		// Provider.Close stops refresh and health checks. Actual proxy clients
		// from inline or HTTP providers are not included in cfg.Proxies.
		if p.VehicleType() != P.Compatible {
			for _, node := range p.Proxies() {
				_ = node.Close()
			}
		}
	}
	for _, p := range cfg.RuleProviders {
		if closer, ok := p.(io.Closer); ok {
			_ = closer.Close()
		}
	}
	for _, p := range cfg.Proxies {
		_ = p.Close()
	}
}

// Stats returns the current session's byte counters.
func Stats() string {
	up, down := statistic.DefaultManager.Total()
	return fmt.Sprintf(`{"upTotal":%d,"downTotal":%d}`, up, down)
}

type group struct {
	Name       string            `json:"name"`
	Options    []string          `json:"options"`
	Selected   string            `json:"selected"`
	Type       string            `json:"type"`
	Selectable bool              `json:"selectable"`
	Implicit   bool              `json:"implicit,omitempty"`
	Icon       string            `json:"icon,omitempty"`
	Types      map[string]string `json:"types,omitempty"`
	Dialers    map[string]string `json:"dialers"`
}

func groupIcon(value string) string {
	value = strings.TrimSpace(value)
	u, err := url.Parse(value)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || strings.Contains(value, "\\") {
		return ""
	}
	return u.String()
}

func (cfg *parsedProfile) groupsJSON() string {
	groups := make([]group, 0, len(cfg.groupOrder))
	for _, name := range cfg.groupOrder {
		proxy := cfg.Proxies[name]
		if proxy == nil {
			continue
		}
		s, ok := proxy.Adapter().(outboundgroup.ProxyGroup)
		if !ok || s.Hidden() {
			continue
		}
		g := group{
			Name: name, Type: s.Type().String(), Icon: groupIcon(s.Icon()),
			Selectable: s.Type() == C.Selector,
			Implicit:   cfg.implicitGlobal && name == "GLOBAL",
			Options:    []string{}, Types: make(map[string]string),
		}
		for _, p := range s.Proxies() {
			// Remote providers may be empty before ApplyConfig or repeat names.
			// Mihomo resolves selections by name to the first matching proxy.
			if p.Type() == C.Compatible || g.Types[p.Name()] != "" {
				continue
			}
			g.Options = append(g.Options, p.Name())
			g.Types[p.Name()] = p.Type().String()
			// An intermediate dialer need not be a member of the visible group.
			for next, depth := p, 0; next != nil && depth < 64; depth++ {
				if _, already := g.Dialers[next.Name()]; already {
					break
				}
				if _, policy := next.Adapter().(outboundgroup.ProxyGroup); policy {
					break
				}
				via := next.ProxyInfo().DialerProxy
				if via == "" {
					break
				}
				if g.Dialers == nil {
					g.Dialers = make(map[string]string)
				}
				g.Dialers[next.Name()] = via
				next = cfg.Proxies[via]
			}
		}
		for _, via := range g.Dialers {
			if hop := cfg.Proxies[via]; hop != nil {
				if _, policy := hop.Adapter().(outboundgroup.ProxyGroup); !policy {
					g.Types[via] = hop.Type().String()
				}
			}
		}
		if len(g.Options) > 0 {
			g.Selected = s.Now()
		}
		groups = append(groups, g)
	}
	data, _ := json.Marshal(groups)
	return string(data)
}

func Groups() string {
	mu.Lock()
	defer mu.Unlock()
	if active == nil {
		return "[]"
	}
	return active.groupsJSON()
}

func SelectProxy(group, name string) error {
	mu.Lock()
	defer mu.Unlock()
	if active == nil {
		return errStopped
	}
	if p := active.Proxies[group]; p != nil {
		if s, ok := p.Adapter().(*outboundgroup.Selector); ok && !s.Hidden() && s.Set(name) == nil {
			return nil
		}
	}
	return errors.New("代理组或节点不存在")
}

func SetMode(mode string) error {
	mu.Lock()
	defer mu.Unlock()
	if active == nil {
		return errStopped
	}
	m, ok := tunnel.ModeMapping[mode]
	if !ok {
		return errMode
	}
	tunnel.SetMode(m)
	return nil
}
