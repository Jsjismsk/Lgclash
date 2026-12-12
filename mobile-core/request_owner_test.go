package mobilecore

import (
	"net"
	"net/netip"
	"syscall"
	"testing"

	C "github.com/metacubex/mihomo/constant"
)

type testOwner func(int64, []byte, int64, []byte, int64) int64

func (f testOwner) Lookup(proto int64, src []byte, sport int64, dst []byte, dport int64) int64 {
	return f(proto, src, sport, dst, dport)
}

func TestFlowOwner(t *testing.T) {
	m := &C.Metadata{
		Type: C.TUN, NetWork: C.TCP,
		SrcIP: netip.MustParseAddr("172.19.0.1"), SrcPort: 47001,
		DstIP: netip.MustParseAddr("198.18.0.15"), DstPort: 443,
	}
	if flowOwner(m) != 0 {
		t.Fatal("owner should be unknown without Android support")
	}
	calls := 0
	SetConnectionOwner(testOwner(func(protocol int64, src []byte, sport int64, dst []byte, dport int64) int64 {
		calls++
		if protocol != syscall.IPPROTO_TCP || net.IP(src).String() != "172.19.0.1" || sport != 47001 ||
			net.IP(dst).String() != "198.18.0.15" || dport != 443 {
			t.Fatal("unexpected owner lookup")
		}
		if calls > 1 {
			return -1
		}
		return 10123
	}))
	t.Cleanup(func() { SetConnectionOwner(nil) })
	if flowOwner(m) != 10123 || flowOwner(m) != 0 {
		t.Fatal("must not reuse an earlier UID for the same socket tuple")
	}
	m.Type = C.INNER
	if flowOwner(m) != 0 {
		t.Fatal("internal connections have no TUN owner")
	}
	m.Type, m.DstIP, m.Host = C.TUN, netip.Addr{}, "test.invalid"
	if flowOwner(m) != 0 || calls != 2 {
		t.Fatal("must not look up guessed IPs for missing tuples")
	}
}
