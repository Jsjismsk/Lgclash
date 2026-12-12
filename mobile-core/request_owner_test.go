package mobilecore

import (
	"context"
	"github.com/miekg/dns"
	"net"
	"net/netip"
	"sync"
	"sync/atomic"
	"syscall"
	"testing"
	"testing/synctest"
	"time"

	C "github.com/metacubex/mihomo/constant"
)

type testOwner func(int64, []byte, int64, []byte, int64) int64

func (f testOwner) Lookup(proto int64, src []byte, sport int64, dst []byte, dport int64) int64 {
	return f(proto, src, sport, dst, dport)
}

func waitForOwners(t *testing.T) {
	t.Helper()
	for deadline := time.Now().Add(time.Second); len(ownerSlots) > 0; {
		if time.Now().After(deadline) {
			t.Fatal("owner lookup did not finish")
		}
		time.Sleep(time.Millisecond)
	}
}

// Model a blocked Android Binder call. The relay must finish without it.
func holdOwner(t *testing.T, lookup testOwner) func() {
	t.Helper()
	gate := make(chan struct{})
	release := sync.OnceFunc(func() { close(gate) })
	SetConnectionOwner(testOwner(func(proto int64, src []byte, sport int64, dst []byte, dport int64) int64 {
		select {
		case <-gate:
			return lookup(proto, src, sport, dst, dport)
		case <-time.After(4 * time.Second):
			return -1
		}
	}))
	t.Cleanup(func() {
		SetConnectionOwner(nil)
		release()
		waitForOwners(t)
	})
	return func() {
		release()
		waitForOwners(t)
	}
}

func TestFlowOwner(t *testing.T) {
	m := &C.Metadata{
		Type: C.TUN, NetWork: C.TCP,
		SrcIP: netip.MustParseAddr("172.19.0.1"), SrcPort: 47001,
		DstIP: netip.MustParseAddr("198.18.0.15"), DstPort: 443,
	}
	if flowOwner(m) != nil {
		t.Fatal("owner should be unknown without Android support")
	}
	var calls atomic.Int32
	SetConnectionOwner(testOwner(func(protocol int64, src []byte, sport int64, dst []byte, dport int64) int64 {
		if protocol != syscall.IPPROTO_TCP || net.IP(src).String() != "172.19.0.1" || sport != 47001 ||
			net.IP(dst).String() != "198.18.0.15" || dport != 443 {
			return -1
		}
		if calls.Add(1) > 1 {
			return -1
		}
		return 10123
	}))
	t.Cleanup(func() { SetConnectionOwner(nil) })
	first := flowOwner(m)
	waitForOwners(t)
	second := flowOwner(m)
	waitForOwners(t)
	if first == nil || first.Load() != 10123 || second == nil || second.Load() != 0 {
		t.Fatal("must not reuse an earlier UID for the same socket tuple")
	}
	m.Type = C.INNER
	if flowOwner(m) != nil {
		t.Fatal("internal connections have no TUN owner")
	}
	m.Type, m.DstIP, m.Host = C.TUN, netip.Addr{}, "test.invalid"
	if flowOwner(m) != nil || calls.Load() != 2 {
		t.Fatal("must not look up guessed IPs for missing tuples")
	}
}

func TestFlowOwnerBurst(t *testing.T) {
	release := holdOwner(t, func(int64, []byte, int64, []byte, int64) int64 { return 10123 })
	f := ownerFlow{syscall.IPPROTO_UDP, netip.MustParseAddrPort("172.19.0.1:4567"), netip.MustParseAddrPort("172.19.0.2:53")}
	for range cap(ownerSlots) {
		if f.startLookup() == nil {
			t.Fatal("lookup unexpectedly dropped")
		}
	}
	if f.startLookup() != nil {
		t.Fatal("burst must not queue more owner lookups")
	}
	release()
}

func TestFlowOwnerIsolation(t *testing.T) {
	for _, action := range []string{"clear", "restart", "evict"} {
		t.Run(action, func(t *testing.T) {
			resetHistory(true)
			defer resetHistory(false)
			release := holdOwner(t, func(int64, []byte, int64, []byte, int64) int64 { return 10123 })
			f := ownerFlow{syscall.IPPROTO_TCP, netip.MustParseAddrPort("172.19.0.1:4567"), netip.MustParseAddrPort("192.0.2.1:443")}
			result := f.startLookup()
			history.normal.add(time.Now(), &requestEntry{owner: result})
			switch action {
			case "clear":
				ClearRequestLog("normal")
			case "restart":
				resetHistory(false)
				resetHistory(true)
			case "evict":
				for range requestLimit - 1 {
					history.normal.add(time.Now(), &requestEntry{})
				}
			}
			history.normal.add(time.Now(), &requestEntry{Host: "new.invalid"})
			s := readRequests(t, "normal", 0)
			release()
			if result == nil || result.Load() != 10123 || readRequests(t, "normal", s.Revision).Items != nil {
				t.Fatal("late owner result leaked into replacement history")
			}
		})
	}
}

// Simulate the race between a cached DNS response, the client closing its
// socket and Android reporting the UID. Fake time keeps these checks stable.
func TestDNSOwnerWindow(t *testing.T) {
	for _, tc := range []struct {
		name                     string
		lookup, resolve, elapsed time.Duration
		uid                      int64
	}{
		{"fast owner", time.Millisecond, 0, time.Millisecond, 10123},
		{"slow owner", 40 * time.Millisecond, 0, 5 * time.Millisecond, 0},
		{"network query", time.Millisecond, 20 * time.Millisecond, 20 * time.Millisecond, 10123},
	} {
		t.Run(tc.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				resetHistory(true)
				defer resetHistory(false)
				closed := make(chan struct{})
				SetConnectionOwner(testOwner(func(int64, []byte, int64, []byte, int64) int64 {
					time.Sleep(tc.lookup)
					select {
					case <-closed:
						return -1
					default:
						return 10123
					}
				}))
				defer SetConnectionOwner(nil)
				svc := requestDNS{dnsReply(func(_ context.Context, q *dns.Msg) (*dns.Msg, error) {
					time.Sleep(tc.resolve)
					return new(dns.Msg).SetReply(q), nil
				})}
				flow := ownerFlow{syscall.IPPROTO_UDP, netip.MustParseAddrPort("172.19.0.1:4538"), netip.MustParseAddrPort("172.19.0.2:53")}
				ctx := context.WithValue(t.Context(), dnsFlowKey{}, flow)
				start := time.Now()
				_, err := svc.ServeMsg(ctx, new(dns.Msg).SetQuestion("app.test.", dns.TypeA))
				close(closed)
				if err != nil || time.Since(start) != tc.elapsed {
					t.Fatalf("unexpected response window %v: %v", time.Since(start), err)
				}
				waitForOwners(t)
				snap := readRequests(t, "dns", 0)
				if snap.DNSCount != 1 || (*snap.Items)[0].UID != tc.uid || (*snap.Items)[0].Duration != tc.resolve.Milliseconds() {
					t.Fatal("incorrect UID or resolver duration")
				}
			})
		})
	}
}
