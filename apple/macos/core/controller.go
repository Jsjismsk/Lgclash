package main

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	mobilecore "liquidglassproxy/mobilecore"
	"net"
	"net/http"
	"strconv"
	"time"

	"github.com/metacubex/mihomo/adapter/outboundgroup"
	"github.com/metacubex/mihomo/common/utils"
	C "github.com/metacubex/mihomo/constant"
	P "github.com/metacubex/mihomo/constant/provider"
	"github.com/metacubex/mihomo/tunnel"
	"github.com/metacubex/mihomo/tunnel/statistic"
)

// Use Mihomo's in-process API. Expose only operations the native client needs,
// never the standalone controller's config, filesystem or upgrade endpoints.
func startController(secret string, selectors *selectorSet) (int, func(), error) {
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return 0, nil, err
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /version", func(w http.ResponseWriter, r *http.Request) {
		respond(w, map[string]any{"meta": true, "version": C.Version})
	})
	mux.HandleFunc("POST /sharing", func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Operation, Address string
			Port               int
		}
		if selectors == nil || json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&req) != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		state, err := mobilecore.DesktopSharing(req.Operation, req.Address, req.Port)
		if err != nil {
			w.WriteHeader(http.StatusBadRequest)
			respond(w, map[string]string{"message": err.Error()})
			return
		}
		respond(w, json.RawMessage(state))
	})
	mux.HandleFunc("GET /proxies", func(w http.ResponseWriter, r *http.Request) {
		respond(w, map[string]any{"proxies": liveProxies()})
	})
	mux.HandleFunc("PUT /failover", func(w http.ResponseWriter, r *http.Request) {
		var body struct{ Group *string }
		if selectors == nil || json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&body) != nil ||
			body.Group == nil || !selectors.configure(*body.Group) {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusBadRequest)
			_ = json.NewEncoder(w).Encode(map[string]string{"message": "该策略组不支持故障切换，请重新选择。"})
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("PUT /proxies/{group}", func(w http.ResponseWriter, r *http.Request) {
		var body struct{ Name string }
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&body) != nil || !selectProxy(r.PathValue("group"), body.Name) {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("GET /proxies/{name}/delay", func(w http.ResponseWriter, r *http.Request) {
		query := r.URL.Query()
		ms, err := strconv.Atoi(query.Get("timeout"))
		name := r.PathValue("name")
		proxy := tunnel.Proxies()[name]
		if proxy == nil {
			proxy = liveProxies()[name]
		}
		if err != nil || ms <= 0 || ms > 30000 || proxy == nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), time.Duration(ms)*time.Millisecond)
		defer cancel()
		url := query.Get("url")
		expected := utils.IntRanges[uint16]{utils.NewRange[uint16](204, 204)}
		delay, err := proxy.URLTest(ctx, url, expected)
		if err != nil || delay == 0 || !proxy.AliveForTestUrl(url) {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		respond(w, map[string]uint16{"delay": delay})
	})
	mux.HandleFunc("PATCH /configs", func(w http.ResponseWriter, r *http.Request) {
		var body struct{ Mode string }
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 128)).Decode(&body) != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		m, ok := tunnel.ModeMapping[body.Mode]
		if !ok {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		tunnel.SetMode(m)
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("GET /connections", func(w http.ResponseWriter, r *http.Request) {
		respond(w, statistic.DefaultManager.Snapshot())
	})
	mux.HandleFunc("DELETE /connections/{id}", func(w http.ResponseWriter, r *http.Request) {
		if c := statistic.DefaultManager.Get(r.PathValue("id")); c != nil {
			_ = c.Close()
		}
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("DELETE /connections", func(w http.ResponseWriter, r *http.Request) {
		statistic.DefaultManager.Range(func(c statistic.Tracker) bool { _ = c.Close(); return true })
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("POST /session-limits", func(w http.ResponseWriter, r *http.Request) {
		data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 512))
		if selectors == nil || err != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		result, err := mobilecore.SessionLimits(string(data))
		if err != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		respond(w, json.RawMessage(result))
	})
	mux.HandleFunc("POST /traffic-window", func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 256))
		if selectors == nil || err != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		result, err := mobilecore.TrafficWindow(string(body))
		if err != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		respond(w, json.RawMessage(result))
	})
	mux.HandleFunc("POST /inspect-rules", func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 16384))
		if selectors == nil || err != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		result, err := mobilecore.RuleDiagnostics(string(body))
		if err != nil {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		respond(w, json.RawMessage(result))
	})
	mux.HandleFunc("GET /rules", func(w http.ResponseWriter, r *http.Request) {
		source := tunnel.Rules()
		rules := make([]map[string]string, 0, len(source))
		for _, rule := range source {
			rules = append(rules, map[string]string{"type": rule.RuleType().String(), "payload": rule.Payload(), "proxy": rule.Adapter()})
		}
		respond(w, map[string]any{"rules": rules})
	})
	server := &http.Server{ReadTimeout: 5 * time.Second, WriteTimeout: 35 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 16384,
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+secret)) != 1 {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			w.Header().Set("Cache-Control", "no-store")
			mux.ServeHTTP(w, r)
		})}
	if selectors != nil {
		mobilecore.BeginTrafficWindow()
	}
	go func() { _ = server.Serve(ln) }()
	return ln.Addr().(*net.TCPAddr).Port, func() {
		_ = server.Close()
		if selectors != nil {
			mobilecore.CloseSharing()
			mobilecore.EndTrafficWindow()
		}
	}, nil
}

func respond(w http.ResponseWriter, body any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(body)
}

func liveProxies() map[string]C.Proxy {
	base := tunnel.Proxies()
	all := make(map[string]C.Proxy, len(base))
	for k, v := range base {
		all[k] = v
	}
	for _, provider := range tunnel.Providers() {
		if provider.VehicleType() == P.Compatible {
			continue
		}
		for _, node := range provider.Proxies() {
			if _, ok := all[node.Name()]; !ok {
				all[node.Name()] = node
			}
		}
	}
	return all
}

func selectProxy(group, name string) bool {
	return setSelection(tunnel.Proxies()[group], name)
}

func setSelection(proxy C.Proxy, name string) bool {
	if proxy == nil || name == "" {
		return false
	}
	selector, ok := proxy.Adapter().(outboundgroup.SelectAble)
	return ok && selector.Set(name) == nil
}

// Initial() can fail without ApplyConfig returning an error. Do not report
// success with empty providers or silently drop their rules.
func checkOutbounds(root profileRoutes) error {
	for _, node := range root.Proxies {
		name, _ := node["name"].(string)
		if tunnel.Proxies()[name] == nil {
			return errValidation
		}
	}
	for name := range root.Providers {
		if p := tunnel.Providers()[name]; p == nil || p.Count() == 0 {
			return errors.New("代理提供器没有加载到可用节点。")
		}
	}
	for _, p := range tunnel.RuleProviders() {
		if p.Count() == 0 {
			return errors.New("规则提供器为空或下载失败。")
		}
	}
	return nil
}

func (p routePlan) shouldProbe(mode string) bool {
	return p.autoGroup != "" && len(p.candidates) > 0 && (mode == "rule" || mode == "global" && p.picks["GLOBAL"] == p.autoGroup)
}

func selectReachable(ctx context.Context, plan routePlan, proxies map[string]C.Proxy, url string) bool {
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	// Try the next three if the first batch fails. Keep the original
	// three-second startup budget and never fan out across a whole feed.
	for start := 0; start < len(plan.candidates) && ctx.Err() == nil; start += 3 {
		end := min(start+3, len(plan.candidates))
		budget := 3 * time.Second
		if end < len(plan.candidates) {
			budget /= 2
		}
		batch, stop := context.WithTimeout(ctx, budget)
		ok := probeBatch(batch, proxies, plan.autoGroup, plan.candidates[start:end], url)
		stop()
		if ok {
			return true
		}
	}
	return false
}

func probeBatch(ctx context.Context, proxies map[string]C.Proxy, group string, candidates []string, url string) bool {
	expected, _ := utils.NewUnsignedRanges[uint16]("204")
	responses := make(chan string, len(candidates))
	for _, name := range candidates {
		go func() {
			proxy := proxies[name]
			if isEndpoint(proxy) {
				delay, err := proxy.URLTest(ctx, url, expected)
				if err == nil && delay > 0 && proxy.AliveForTestUrl(url) {
					responses <- name
					return
				}
			}
			responses <- ""
		}()
	}
	for range candidates {
		select {
		case <-ctx.Done():
			return false
		case name := <-responses:
			if name != "" && setSelection(proxies[group], name) {
				return true
			}
		}
	}
	return false
}
