//go:build mihomo_overlay && with_gvisor && (darwin || linux)

package mobilecore

import (
	"net"
	"net/netip"
	"slices"
	"strings"
	"testing"
	"time"

	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/tunnel"
	"github.com/metacubex/mihomo/tunnel/statistic"
)

func TestRequestTCP(t *testing.T) {
	var seen requestSnapshot
	localConnect(t, func() {
		// The relay updates counters after the receiver has read the bytes.
		for deadline := time.Now().Add(time.Second); time.Now().Before(deadline); {
			seen = readRequests(t, "normal", 0)
			if len(*seen.Items) == 1 && (*seen.Items)[0].Download == 4 {
				break
			}
			time.Sleep(time.Millisecond)
		}
	})
	if seen.NormalCount != 1 || seen.DNSCount != 0 {
		t.Fatalf("unexpected connection counts: %+v", seen)
	}
	active := (*seen.Items)[0]
	if active.Network != "TCP" || active.Status != "active" || active.Host != "test.invalid" || active.Source != "172.19.0.1:45234" ||
		active.Destination != "test.invalid:443" || !slices.Equal(active.Chains, []string{"GLOBAL", "Local"}) ||
		active.Rule == "" || active.Upload != 4 || active.Download != 4 {
		t.Fatalf("unexpected active connection: %+v", active)
	}
	s := readRequests(t, "normal", seen.Revision)
	if s.Items == nil || len(*s.Items) != 1 {
		t.Fatal("closing the TCP connection should update the existing record")
	}
	e := (*s.Items)[0]
	if e.ID != active.ID || e.Status != "closed" || e.Upload != 4 || e.Download != 4 ||
		strings.Contains(RequestLog("normal", 0), "ping") {
		t.Fatalf("bad final connection: %+v", e)
	}
}

func TestRequestClearActive(t *testing.T) {
	localConnect(t, func() {
		active := (*readRequests(t, "normal", 0).Items)[0]
		ClearRequestLog("normal")
		if CloseRequest(active.ID, active.Time) {
			t.Fatal("cleared entry could still close its connection")
		}
		if statistic.DefaultManager.Snapshot().Connections == nil {
			t.Fatal("clearing history closed an active connection")
		}
	})
	if readRequests(t, "normal", 0).NormalCount != 0 {
		t.Fatal("closing a cleared connection restored its history")
	}
}

func TestCloseRequestOnlyMatchesALiveRecord(t *testing.T) {
	var id string
	var started int64
	localConnect(t, func() {
		items := *readRequests(t, "normal", 0).Items
		if len(items) != 1 || items[0].Status != "active" {
			t.Fatal("no live request")
		}
		id, started = items[0].ID, items[0].Time
		if CloseRequest("", started) || CloseRequest("unknown", started) || CloseRequest(id, started+1) {
			t.Fatal("unrelated request was closed")
		}
		if !CloseRequest(id, started) || statistic.DefaultManager.Get(id) != nil {
			t.Fatal("active request was not disconnected")
		}
	})
	if CloseRequest(id, started) {
		t.Fatal("closed request accepted twice")
	}
	if got := (*readRequests(t, "normal", 0).Items)[0]; got.Status != "closed" || got.ID != id {
		t.Fatal("the connection's original history entry was lost")
	}
}

func TestRequestFailedDial(t *testing.T) {
	// Reject the local socket before connect. A terminal failure should be
	// recorded exactly once, even when Mihomo retries the same route.
	if err := Start(sample, t.TempDir(), int64(vpnPair(t)[0]), guardFunc(func(int64) bool { return false }), "rule"); err != nil {
		t.Fatal(err)
	}
	client, inbound := net.Pipe()
	defer client.Close()
	tunnel.Tunnel.HandleTCPConn(inbound, &C.Metadata{
		Type: C.TUN, NetWork: C.TCP, SrcIP: netip.MustParseAddr("172.19.0.1"), SrcPort: 45234,
		Host: "test.invalid", DstPort: 443, InUser: "private-user", ProcessPath: "private-process",
	})
	s := readRequests(t, "normal", 0)
	if len(*s.Items) != 1 || (*s.Items)[0].Status != "failed" || strings.Contains(RequestLog("normal", 0), "private-") {
		t.Fatalf("bad failed dial log: %s", RequestLog("normal", 0))
	}
}

type requestPacket chan string

func (requestPacket) Data() []byte { return []byte("ping") }
func (requestPacket) Drop()        {}
func (requestPacket) LocalAddr() net.Addr {
	return &net.UDPAddr{IP: net.IPv4(172, 19, 0, 1), Port: 44223}
}
func (p requestPacket) WriteBack(data []byte, _ net.Addr) (int, error) {
	p <- string(data)
	return len(data), net.ErrClosed // close the test association after its first response
}

func TestRequestUDP(t *testing.T) {
	server, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	defer server.Close()
	port := uint16(server.LocalAddr().(*net.UDPAddr).Port)
	release := holdOwner(t, func(protocol int64, src []byte, sport int64, dst []byte, dport int64) int64 {
		if protocol == 17 && sport == 44223 && dport == int64(port) && net.IP(dst).String() == "127.0.0.1" {
			return 10124
		}
		return -1
	})
	if err := Start(sample, t.TempDir(), int64(vpnPair(t)[0]), guardFunc(func(int64) bool { return true }), "direct"); err != nil {
		t.Fatal(err)
	}
	p := make(requestPacket, 1)
	tunnel.Tunnel.HandleUDPPacket(p, &C.Metadata{
		Type: C.TUN, NetWork: C.UDP, SrcIP: netip.MustParseAddr("172.19.0.1"), SrcPort: 44223,
		DstIP: netip.MustParseAddr("127.0.0.1"), DstPort: port,
	})
	server.SetDeadline(time.Now().Add(3 * time.Second))
	b := make([]byte, 32)
	n, addr, err := server.ReadFromUDP(b)
	if err != nil || string(b[:n]) != "ping" {
		t.Fatalf("missing local UDP request: %v", err)
	}
	if _, err := server.WriteToUDP([]byte("pong"), addr); err != nil {
		t.Fatal(err)
	}
	select {
	case reply := <-p:
		if reply != "pong" {
			t.Fatal("unexpected local UDP response")
		}
	case <-time.After(3 * time.Second):
		t.Fatal("missing local UDP response")
	}

	// Read only after the exchange. A polling-only implementation would lose
	// the entry as soon as the handler finishes.
	for deadline := time.Now().Add(time.Second); time.Now().Before(deadline); {
		log := readRequests(t, "normal", 0)
		items := *log.Items
		if len(items) == 1 && items[0].Status == "closed" {
			release()
			next := readRequests(t, "normal", log.Revision)
			if items[0].UID != 0 || next.Items == nil || len(*next.Items) != 1 {
				t.Fatal("closed UDP record did not receive its late owner")
			}
			e := (*next.Items)[0]
			if e.UID != 10124 || e.Network != "UDP" || e.Host != "127.0.0.1" || e.Upload != 4 || e.Download != 4 ||
				!slices.Equal(e.Chains, []string{"DIRECT"}) {
				t.Fatalf("unexpected UDP record: %+v", e)
			}
			return
		}
		time.Sleep(time.Millisecond)
	}
	t.Fatalf("UDP history was lost: %s", RequestLog("normal", 0))
}

func TestVpnIPv6Request(t *testing.T) {
	// Force a local REJECT rule so the original packet must travel through
	// gVisor, the TUN listener and Mihomo's normal routing path without egress.
	dst := netip.MustParseAddrPort("[2001:db8::5]:443")
	pair := vpnPair(t)
	profile := "ipv6: true\n" + strings.Replace(sample, "MATCH,自动选择", "IP-CIDR6,2001:db8::/32,REJECT,no-resolve", 1)
	release := holdOwner(t, func(protocol int64, src []byte, sport int64, remote []byte, dport int64) int64 {
		if protocol == 17 && sport == 41000 && dport == 443 && net.IP(src).String() == vpnAddr6 &&
			net.IP(remote).String() == dst.Addr().String() {
			return 10234
		}
		return -1
	})
	if err := Start(profile, t.TempDir(), int64(pair[0]), guardFunc(func(int64) bool { return false }), "rule"); err != nil {
		t.Fatal(err)
	}
	sendVPNPacket(t, pair, dst, []byte("offline"))
	for deadline := time.Now().Add(3 * time.Second); time.Now().Before(deadline); time.Sleep(time.Millisecond) {
		log := readRequests(t, "normal", 0)
		if log.NormalCount == 0 || (*log.Items)[0].Status != "closed" {
			continue
		}
		release()
		entry := (*readRequests(t, "normal", 0).Items)[0]
		if entry.UID != 10234 || entry.Network != "UDP" || entry.Source != "["+vpnAddr6+"]:41000" ||
			entry.Destination != dst.String() || !slices.Equal(entry.Chains, []string{"REJECT"}) || log.DNSCount != 0 {
			t.Fatalf("unexpected IPv6 request: %+v", entry)
		}
		return
	}
	t.Fatalf("IPv6 packet was not routed: %s", RequestLog("normal", 0))
}
