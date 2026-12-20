package mobilecore

import (
	"encoding/json"
	"errors"
	"net/netip"
	"net/url"
	"path/filepath"
	"sort"
	"strconv"
	"strings"

	C "github.com/metacubex/mihomo/constant"
	P "github.com/metacubex/mihomo/constant/provider"
	"github.com/metacubex/mihomo/rules/common"
	"github.com/metacubex/mihomo/tunnel"
	"golang.org/x/net/idna"
)

var errInspect = errors.New("无法检查规则，请核对目标和连接状态")

const rulePageSize = 64

type inspection struct {
	Operation, Search, Filter, Provider, Order string
	Offset                                     int
	Host, IP, Network, Process                 string
	Port                                       uint16
}
type ruleLine struct {
	Index     int      `json:"index"`
	Type      string   `json:"type"`
	Payload   string   `json:"payload"`
	Target    string   `json:"target"`
	Hits      uint64   `json:"hits"`
	Misses    uint64   `json:"misses"`
	Last      int64    `json:"last"`
	Providers []string `json:"providers,omitempty"`
}
type setSummary struct {
	Name       string `json:"name"`
	Behavior   string `json:"behavior"`
	Count      int    `json:"count"`
	Remote     bool   `json:"remote"`
	References int    `json:"references"`
}
type rulePage struct {
	Total   int          `json:"total"`
	Matched int          `json:"matched"`
	Used    int          `json:"used"`
	Hits    uint64       `json:"hits"`
	Items   []ruleLine   `json:"items"`
	Sources []setSummary `json:"sources"`
	Live    bool         `json:"live"`
}

func parseInspection(text string) (inspection, error) {
	var q inspection
	if len(text) > 16384 || json.Unmarshal([]byte(text), &q) != nil || q.Offset < 0 || q.Offset > 1<<24 ||
		len(q.Search) > 512 || len(q.Provider) > 1024 || len(q.Process) > 1024 || len(q.Host) > 4096 || len(q.IP) > 80 {
		return q, errInspect
	}
	q.Search = strings.ToLower(strings.TrimSpace(q.Search))
	return q, nil
}

func lineOf(rule C.Rule, i int) ruleLine {
	line := ruleLine{Index: i + 1, Type: rule.RuleType().String(), Target: rule.Adapter(), Payload: logLabel(rule.Payload()), Providers: rule.ProviderNames()}
	if item, ok := rule.(C.RuleWrapper); ok {
		line.Hits = item.HitCount()
		line.Misses = item.MissCount()
		line.Last = max(0, item.HitAt().UnixMilli())
	}
	return line
}

func pageOf(q inspection, count int, get func(int) ruleLine, sources []setSummary, live bool) rulePage {
	result := rulePage{Total: count, Items: []ruleLine{}, Sources: sources, Live: live}
	refs := map[string]int{}
	top := []ruleLine{}
	for i := 0; i < count; i++ {
		row := get(i)
		result.Hits += row.Hits
		if row.Hits > 0 {
			result.Used++
		}
		inGroup := q.Provider == ""
		for _, name := range row.Providers {
			refs[name]++
			if name == q.Provider {
				inGroup = true
			}
		}
		if !inGroup || q.Filter == "hits" && row.Hits == 0 || q.Filter == "unused" && row.Hits != 0 || q.Filter == "sets" && len(row.Providers) == 0 {
			continue
		}
		if q.Search != "" {
			if strings.HasPrefix(q.Search, "#") {
				if "#"+strconv.Itoa(row.Index) != q.Search {
					continue
				}
			} else if !strings.Contains(strings.ToLower(row.Type+" "+row.Payload+" "+row.Target), q.Search) {
				continue
			}
		}
		result.Matched++
		if q.Order == "hits" || q.Order == "recent" {
			top = append(top, row)
		} else if result.Matched > q.Offset && len(result.Items) < rulePageSize {
			result.Items = append(result.Items, row)
		}
	}
	if len(top) > 0 {
		sort.SliceStable(top, func(i, j int) bool {
			if q.Order == "recent" {
				return top[i].Last > top[j].Last
			}
			return top[i].Hits > top[j].Hits
		})
		result.Items = append(result.Items, top[min(len(top), q.Offset):min(len(top), q.Offset+rulePageSize)]...)
	}
	for i := range sources {
		sources[i].References = refs[sources[i].Name]
	}
	sort.Slice(sources, func(i, j int) bool { return sources[i].Name < sources[j].Name })
	return result
}

// OfflineRules reads only the app-managed profile. No provider initialization,
// socket creation, process lookup or resolver access is required.
func OfflineRules(profile, options, query string) (result string, err error) {
	defer func() {
		if recover() != nil {
			result, err = "", errInspect
		}
	}()
	q, err := parseInspection(query)
	if err != nil || q.Operation != "page" {
		return "", errInspect
	}
	opts, err := readOptions(options)
	if err != nil {
		return "", err
	}
	data, err := effectiveRaw(profile, opts)
	if err != nil {
		return "", err
	}
	sources := []setSummary{}
	for name, p := range data.RuleProvider {
		behavior, _ := p["behavior"].(string)
		items, _ := p["payload"].([]any)
		sources = append(sources, setSummary{Name: name, Behavior: behavior, Count: len(items), Remote: p["type"] == "http"})
	}
	body, err := json.Marshal(pageOf(q, len(data.Rule), func(i int) ruleLine {
		kind, payload, target, _ := common.ParseRulePayload(data.Rule[i], true)
		r := ruleLine{Index: i + 1, Type: kind, Payload: logLabel(payload), Target: target}
		if kind == "RULE-SET" {
			r.Providers = []string{payload}
		}
		return r
	}, sources, false))
	return string(body), err
}

func RuleDiagnostics(query string) (result string, err error) {
	mu.Lock()
	defer mu.Unlock()
	defer func() {
		if recover() != nil {
			result, err = "", errInspect
		}
	}()
	q, err := parseInspection(query)
	if err != nil {
		return "", err
	}
	if len(tunnel.Proxies()) == 0 {
		return "", errStopped
	}
	rules := tunnel.Rules()
	var output any
	switch q.Operation {
	case "trace":
		output, err = traceRules(q, rules, tunnel.Proxies())
	case "refresh":
		provider := tunnel.RuleProviders()[q.Provider]
		if provider == nil || provider.VehicleType() != P.HTTP || provider.Update() != nil {
			return "", errors.New("更新规则集失败")
		}
		output = map[string]int{"count": provider.Count()}
	case "page":
		sets := []setSummary{}
		for name, p := range tunnel.RuleProviders() {
			sets = append(sets, setSummary{Name: name, Behavior: p.Behavior().String(), Count: p.Count(), Remote: p.VehicleType() == P.HTTP})
		}
		output = pageOf(q, len(rules), func(i int) ruleLine { return lineOf(rules[i], i) }, sets, true)
	default:
		return "", errInspect
	}
	if err != nil {
		return "", err
	}
	body, err := json.Marshal(output)
	return string(body), err
}

type decision struct {
	Host           string    `json:"host"`
	IP             string    `json:"ip,omitempty"`
	Port           uint16    `json:"port"`
	Network        string    `json:"network"`
	Mode           string    `json:"mode"`
	Path           []string  `json:"path"`
	Rule           *ruleLine `json:"rule,omitempty"`
	Checked        int       `json:"checked"`
	MissingIP      bool      `json:"missingIP"`
	MissingProcess bool      `json:"missingProcess"`
	Dynamic        bool      `json:"dynamic"`
	SkippedUDP     int       `json:"skippedUDP"`
}

func testMetadata(q inspection) (*C.Metadata, error) {
	host := strings.TrimSpace(q.Host)
	if host == "" || strings.ContainsAny(host, "\r\n\x00\t") {
		return nil, errInspect
	}
	m := &C.Metadata{NetWork: C.TCP, DstPort: q.Port, Type: C.INNER}
	if q.Network == "udp" {
		m.NetWork = C.UDP
	} else if q.Network != "tcp" && q.Network != "" {
		return nil, errInspect
	}
	if strings.Contains(host, "://") {
		u, err := url.Parse(host)
		if err != nil || u.User != nil || u.Hostname() == "" || u.Scheme != "https" && u.Scheme != "http" {
			return nil, errInspect
		}
		host = u.Hostname()
		if u.Port() != "" {
			n, err := strconv.ParseUint(u.Port(), 10, 16)
			if err != nil || n == 0 {
				return nil, errInspect
			}
			m.DstPort = uint16(n)
		} else if u.Scheme == "http" {
			m.DstPort = 80
		} else {
			m.DstPort = 443
		}
	} else if p, err := netip.ParseAddrPort(host); err == nil {
		if p.Port() == 0 {
			return nil, errInspect
		}
		host = p.Addr().String()
		m.DstPort = p.Port()
	} else if name, port, ok := strings.Cut(host, ":"); ok && !strings.Contains(port, ":") {
		n, err := strconv.ParseUint(port, 10, 16)
		if err != nil || n == 0 {
			return nil, errInspect
		}
		m.DstPort = uint16(n)
		host = name
	}
	if m.DstPort == 0 {
		m.DstPort = 443
	}
	if strings.HasPrefix(host, "[") && strings.HasSuffix(host, "]") {
		host = host[1 : len(host)-1]
	}
	if ip, err := netip.ParseAddr(host); err == nil {
		if ip.Zone() != "" || strings.TrimSpace(q.IP) != "" {
			return nil, errInspect
		}
		m.DstIP = ip.Unmap()
	} else {
		domain, err := idna.Lookup.ToASCII(strings.ToLower(strings.TrimSuffix(host, ".")))
		if err != nil || domain == "" || len(domain) > 253 {
			return nil, errInspect
		}
		for _, label := range strings.Split(domain, ".") {
			if len(label) == 0 || len(label) > 63 {
				return nil, errInspect
			}
		}
		m.Host = domain
		if address := strings.TrimSpace(q.IP); address != "" {
			ip, err := netip.ParseAddr(address)
			if err != nil || ip.Zone() != "" {
				return nil, errInspect
			}
			m.DstIP = ip.Unmap()
		}
	}
	if process := strings.TrimSpace(q.Process); process != "" {
		m.ProcessPath = process
		m.Process = filepath.Base(process)
	}
	return m, nil
}

// Match unwrapped rules against disposable metadata. Simulations must never
// increment live counters, perform DNS lookups or trigger a real rematch.
func traceRules(q inspection, rules []C.Rule, proxies map[string]C.Proxy) (decision, error) {
	var out decision
	m, err := testMetadata(q)
	if err != nil {
		return out, err
	}
	out.Host = m.Host
	if m.DstIP.IsValid() {
		out.IP = m.DstIP.String()
	}
	out.Network = m.NetWork.String()
	out.Port = m.DstPort
	out.Mode = tunnel.Mode().String()
	resolve := func(name string) ([]string, C.AdapterType) {
		path := []string{}
		for a := proxies[name]; a != nil && len(path) < 32; a = a.Unwrap(m, false) {
			path = append(path, a.Name())
			switch a.Type() {
			case C.Pass, C.PassRule, C.Rematch, C.LoadBalance:
				return path, a.Type()
			}
		}
		return path, C.Direct
	}
	helper := C.RuleMatchHelper{
		ResolveIP: func() {
			if !m.DstIP.IsValid() {
				out.MissingIP = true
			}
		},
		FindProcess: func() {
			if m.Process == "" {
				out.MissingProcess = true
			}
		},
		CheckPassRule: func(name string) bool { _, kind := resolve(name); return kind == C.PassRule },
	}
	for i, rule := range rules {
		out.Checked++
		inner := rule
		if wrapped, ok := rule.(C.RuleWrapper); ok {
			if wrapped.IsDisabled() {
				continue
			}
			inner = wrapped.Unwrap()
		}
		ok, target := inner.Match(m, helper)
		adapter := proxies[target]
		if !ok || adapter == nil {
			continue
		}
		path, kind := resolve(target)
		if kind == C.Pass || kind == C.PassRule {
			continue
		}
		out.Dynamic = kind == C.Rematch || kind == C.LoadBalance
		if !out.Dynamic && m.NetWork == C.UDP && !adapter.SupportUDP() {
			out.SkippedUDP++
			continue
		}
		hit := lineOf(rule, i)
		hit.Target = target
		out.Rule = &hit
		out.Path = path
		return out, nil
	}
	out.Path = []string{"DIRECT"}
	return out, nil
}
