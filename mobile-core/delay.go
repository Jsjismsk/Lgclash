package mobilecore

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"net/url"
	"sync"
	"time"

	"github.com/metacubex/mihomo/adapter"
	"github.com/metacubex/mihomo/adapter/outboundgroup"
	"github.com/metacubex/mihomo/common/utils"
	C "github.com/metacubex/mihomo/constant"
)

const (
	delayWorkers = 20
	delayTimeout = 5 * time.Second
)

type delayTarget struct {
	name  string
	proxy C.Proxy
}

type delayResult struct {
	Name string `json:"name"`
	MS   int    `json:"ms"`
}

type delayProgress struct {
	Done      bool          `json:"done"`
	Total     int           `json:"total"`
	Completed int           `json:"completed"`
	Results   []delayResult `json:"results"`
}

// The lifecycle mutex owns the current job. Workers never acquire it, even
// when the client doesn't poll, so Stop can drain them before closing proxies.
var currentDelay *delayTest

type delayTest struct {
	id        string
	cancel    context.CancelFunc
	finished  chan struct{}
	updates   chan delayResult
	completed int
}

// StartDelayTest tests one option or an entire policy group when name is empty.
// Pass empty yaml and home for a running VPN. Only an offline profile uses
// the saved JSON selections. It starts no listeners or provider updaters.
func StartDelayTest(yaml, home, group, name, selections string) (string, error) {
	return StartFilteredDelayTest(yaml, home, group, name, selections, "")
}

// StartFilteredDelayTest limits a batch to selected members of the named group.
// Never interpret an explicitly empty or stale list as "test every node".
func StartFilteredDelayTest(yaml, home, group, name, selections, subset string) (string, error) {
	var include map[string]bool
	if subset != "" {
		var names []string
		if name != "" || json.Unmarshal([]byte(subset), &names) != nil || len(names) == 0 {
			return "", errors.New("没有可测试的节点")
		}
		include = make(map[string]bool, len(names))
		for _, entry := range names {
			include[entry] = true
		}
	}
	mu.Lock()
	defer mu.Unlock()
	if active != nil && (yaml != "" || home != "") {
		return "", errRunning
	}
	if active == nil && yaml == "" {
		return "", errStopped
	}
	cancelDelayLocked()
	cfg := active
	var offline *parsedProfile
	if cfg == nil {
		var saved map[string]string
		if selections != "" && json.Unmarshal([]byte(selections), &saved) != nil {
			return "", errors.New("无法读取已选节点")
		}
		var err error
		cfg, err = parseWithNetwork(yaml, home, network)
		if err != nil {
			return "", err
		}
		offline = cfg
		for key, value := range saved {
			if p := cfg.Proxies[key]; p != nil {
				if s, ok := p.Adapter().(*outboundgroup.Selector); ok {
					_ = s.Set(value)
				}
			}
		}
	}
	targets := delayTargets(cfg.Proxies, group, name)
	if include != nil {
		filtered := targets[:0]
		for _, target := range targets {
			if include[target.name] {
				filtered = append(filtered, target)
			}
		}
		targets = filtered
	}
	if len(targets) == 0 {
		if offline != nil {
			release(offline)
		}
		return "", errors.New("没有可测试的节点")
	}
	// ApplyConfig sets this flag for a running session only.
	adapter.UnifiedDelay.Store(true)
	ctx, cancel := context.WithCancel(context.Background())
	job := &delayTest{
		id: rand.Text(), cancel: cancel,
		finished: make(chan struct{}),
		updates:  make(chan delayResult, len(targets)),
	}
	currentDelay = job
	go job.run(ctx, targets, offline)
	return job.id, nil
}

func delayTargets(proxies map[string]C.Proxy, key, name string) []delayTarget {
	group := proxies[key]
	if group == nil {
		return nil
	}
	s, ok := group.Adapter().(outboundgroup.ProxyGroup)
	if !ok || s.Hidden() {
		return nil
	}
	endpoint, _ := url.Parse(C.DefaultTestURL)
	meta := &C.Metadata{Host: endpoint.Hostname(), DstPort: 443}
	seen := make(map[string]bool)
	var targets []delayTarget
	for _, option := range s.Proxies() {
		if option == nil {
			continue
		}
		key := option.Name()
		if (name != "" && key != name) || seen[key] {
			continue
		}
		// Snapshot nested policies before unlocking. Never select an option
		// or touch a provider merely to measure the route it would take.
		node := testableProxy(option, meta, len(proxies))
		if node == nil {
			continue
		}
		seen[key] = true
		targets = append(targets, delayTarget{name: key, proxy: node})
	}
	return targets
}

func testableProxy(node C.Proxy, meta *C.Metadata, remaining int) C.Proxy {
	for ; node != nil && remaining > 0; remaining-- {
		switch node.Type() {
		case C.Selector, C.Fallback, C.URLTest, C.LoadBalance:
			node = node.Unwrap(meta, false)
		case C.Compatible, C.Reject, C.RejectDrop, C.Pass, C.PassRule, C.Dns, C.Rematch:
			return nil
		default:
			return node
		}
	}
	return nil
}

func (job *delayTest) run(ctx context.Context, targets []delayTarget, offline *parsedProfile) {
	defer close(job.finished)
	defer job.cancel()
	if offline != nil {
		defer release(offline)
	}
	pending := make(chan delayTarget)
	var wg sync.WaitGroup
	for range min(delayWorkers, len(targets)) {
		wg.Go(func() {
			for target := range pending {
				if ctx.Err() != nil {
					return
				}
				ms := measureDelay(ctx, target.proxy)
				job.updates <- delayResult{Name: target.name, MS: ms}
			}
		})
	}
send:
	for _, target := range targets {
		select {
		case pending <- target:
		case <-ctx.Done():
			break send
		}
	}
	close(pending)
	wg.Wait()
}

func measureDelay(parent context.Context, proxy C.Proxy) (ms int) {
	ctx, cancel := context.WithTimeout(parent, testTimeout())
	defer cancel()
	defer func() {
		if recover() != nil {
			ms = -1
		}
	}()
	// URLTest records an unexpected status as unhealthy without returning
	// an error. Check both to reject captive portals and redirects.
	expected := utils.IntRanges[uint16]{utils.NewRange[uint16](204, 204)}
	delay, err := proxy.URLTest(ctx, C.DefaultTestURL, expected)
	if err != nil || ctx.Err() != nil || delay == 0 || !proxy.AliveForTestUrl(C.DefaultTestURL) {
		return -1
	}
	return int(delay)
}

// DelayResults drains only new results. Completed is cumulative. Stale and
// cancelled IDs finish immediately and cannot consume a newer job's results.
func DelayResults(id string) string {
	mu.Lock()
	defer mu.Unlock()
	progress := delayProgress{Done: true, Results: []delayResult{}}
	if job := currentDelay; job != nil && job.id == id {
		progress.Total = cap(job.updates)
		for len(job.updates) > 0 {
			progress.Results = append(progress.Results, <-job.updates)
			job.completed++
		}
		progress.Completed = job.completed
		progress.Done = job.completed == progress.Total
	}
	data, _ := json.Marshal(progress)
	return string(data)
}

// CancelDelayTest cancels the given job, or the current job for an empty ID.
func CancelDelayTest(id string) {
	mu.Lock()
	defer mu.Unlock()
	if currentDelay != nil && (id == "" || currentDelay.id == id) {
		cancelDelayLocked()
	}
}

func cancelDelayLocked() {
	if job := currentDelay; job != nil {
		job.cancel()
		<-job.finished
		currentDelay = nil
	}
}
