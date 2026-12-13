//go:build with_gvisor && (darwin || linux)

package mobilecore

import (
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/metacubex/gvisor/pkg/tcpip"
	"github.com/metacubex/gvisor/pkg/tcpip/checksum"
	"github.com/metacubex/gvisor/pkg/tcpip/header"
	"github.com/metacubex/mihomo/component/resolver"
	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/tunnel"
	"github.com/miekg/dns"
	"golang.org/x/sys/unix"
)

// A local datagram pair exercises gVisor and the actual borrowed-FD path
// without requiring root privileges or creating a system network interface.
func vpnPair(t *testing.T) [2]int {
	t.Helper()
	fds, err := unix.Socketpair(unix.AF_UNIX, unix.SOCK_DGRAM, 0)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		Stop()
		unix.Close(fds[0])
		unix.Close(fds[1])
	})
	if err := unix.SetNonblock(fds[0], true); err != nil {
		t.Fatal(err)
	}
	return fds
}

func sendVPNPacket(t *testing.T, pair [2]int, dst netip.AddrPort, body []byte) {
	t.Helper()
	af, size, src := unix.AF_INET, header.IPv4MinimumSize, vpnAddr
	if dst.Addr().Is6() {
		af, size, src = unix.AF_INET6, header.IPv6MinimumSize, vpnAddr6
	}
	local := tcpip.AddrFromSlice(netip.MustParseAddr(src).AsSlice())
	remote := tcpip.AddrFromSlice(dst.Addr().AsSlice())
	frame := make([]byte, 4+size+header.UDPMinimumSize+len(body))
	packet := frame[4:]
	udp := header.UDP(packet[size:])
	udp.Encode(&header.UDPFields{SrcPort: 41000, DstPort: dst.Port(), Length: uint16(len(udp))})
	copy(udp.Payload(), body)
	if dst.Addr().Is6() {
		header.IPv6(packet).Encode(&header.IPv6Fields{
			PayloadLength: uint16(len(udp)), HopLimit: 64, TransportProtocol: header.UDPProtocolNumber,
			SrcAddr: local, DstAddr: remote,
		})
		pseudo := header.PseudoHeaderChecksum(header.UDPProtocolNumber, local, remote, udp.Length())
		sum := ^checksum.Checksum(udp, pseudo)
		if sum == 0 {
			sum = 0xffff
		}
		udp.SetChecksum(sum)
	} else {
		ip := header.IPv4(packet)
		ip.Encode(&header.IPv4Fields{
			TotalLength: uint16(len(ip)), TTL: 64, Protocol: unix.IPPROTO_UDP,
			SrcAddr: local, DstAddr: remote,
		})
		ip.SetChecksum(^ip.CalculateChecksum())
	}
	if runtime.GOOS == "darwin" { // utun frames have a four-byte address family prefix.
		binary.BigEndian.PutUint32(frame, uint32(af))
		packet = frame
	}
	if _, err := unix.Write(pair[1], packet); err != nil {
		t.Fatal(err)
	}
}

func vpnQuestion(t *testing.T, pair [2]int, server, host string, qtype uint16) *dns.Msg {
	t.Helper()
	query := new(dns.Msg).SetQuestion(dns.Fqdn(host), qtype)
	body, err := query.Pack()
	if err != nil {
		t.Fatal(err)
	}
	sendVPNPacket(t, pair, netip.AddrPortFrom(netip.MustParseAddr(server), 53), body)
	poll := []unix.PollFd{{Fd: int32(pair[1]), Events: unix.POLLIN}}
	for deadline := time.Now().Add(3 * time.Second); ; {
		n, err := unix.Poll(poll, max(1, int(time.Until(deadline).Milliseconds())))
		if err == unix.EINTR && time.Now().Before(deadline) {
			continue
		}
		if err != nil || n != 1 {
			t.Fatalf("no DNS response for %s: %v", host, err)
		}
		break
	}
	response := make([]byte, 1500)
	n, err := unix.Read(pair[1], response)
	if err != nil {
		t.Fatal(err)
	}
	packet := response[:n]
	if runtime.GOOS == "darwin" {
		packet = packet[4:]
	}
	var udp header.UDP
	if server == vpnDNS6 {
		ip := header.IPv6(packet)
		if !ip.IsValid(len(packet)) || ip.SourceAddress().String() != server || ip.DestinationAddress().String() != vpnAddr6 {
			t.Fatal("invalid IPv6 reply")
		}
		udp = header.UDP(ip.Payload())
		if !udp.IsChecksumValid(ip.SourceAddress(), ip.DestinationAddress(), checksum.Checksum(udp.Payload(), 0)) {
			t.Fatal("bad UDPv6 checksum")
		}
	} else {
		udp = header.UDP(header.IPv4(packet).Payload())
	}
	answer := new(dns.Msg)
	if err := answer.Unpack(udp.Payload()); err != nil {
		t.Fatal(err)
	}
	if answer.Id != query.Id || answer.Rcode != dns.RcodeSuccess {
		t.Fatalf("unexpected DNS response: %v", answer)
	}
	return answer
}

func vpnA(t *testing.T, pair [2]int, host string) netip.Addr {
	t.Helper()
	answer := vpnQuestion(t, pair, vpnDNS, host, dns.TypeA)
	if len(answer.Answer) != 1 {
		t.Fatalf("unexpected DNS response: %v", answer)
	}
	record, ok := answer.Answer[0].(*dns.A)
	if !ok {
		t.Fatalf("no A record in %v", answer)
	}
	return netip.AddrFrom4([4]byte(record.A.To4()))
}

func TestVpnDNS(t *testing.T) {
	release := holdOwner(t, func(protocol int64, src []byte, sport int64, dst []byte, dport int64) int64 {
		if protocol == unix.IPPROTO_UDP && sport == 41000 && dport == 53 &&
			net.IP(src).String() == "172.19.0.1" && net.IP(dst).String() == vpnDNS {
			return 10123
		}
		return -1
	})
	pair := vpnPair(t)
	profile := sample + "hosts: {test.invalid: 192.0.2.5}\n"
	if err := Start(profile, t.TempDir(), int64(pair[0]), guardFunc(func(int64) bool { return false }), "rule"); err != nil {
		t.Fatal(err)
	}

	if got := vpnA(t, pair, "test.invalid"); got.String() != "192.0.2.5" {
		t.Fatalf("unexpected DNS response: %v", got)
	}
	log := readRequests(t, "dns", 0)
	if log.NormalCount != 0 || log.DNSCount != 1 || len(*log.Items) != 1 {
		t.Fatalf("unexpected TUN DNS snapshot: %+v", log)
	}
	release()
	next := readRequests(t, "dns", log.Revision)
	if (*log.Items)[0].UID != 0 || !(*log.Items)[0].OwnerPending || next.Items == nil || len(*next.Items) != 1 {
		t.Fatal("DNS response did not precede its late owner result")
	}
	e := (*next.Items)[0]
	if e.UID != 10123 || e.OwnerPending || e.Network != "UDP" || e.Source != "172.19.0.1:41000" || e.Destination != vpnDNS+":53" ||
		e.Host != "test.invalid" || e.QueryType != "A" || e.Status != "NOERROR" || len(e.Answers) != 1 || e.Answers[0] != "192.0.2.5" {
		t.Fatalf("unexpected DNS record: %+v", e)
	}
	Stop()
	stopped := readRequests(t, "dns", log.Revision)
	if stopped.Running || stopped.DNSCount != 0 || len(*stopped.Items) != 0 {
		t.Fatal("DNS history survived stop")
	}
}

func TestVpnDualStackDNS(t *testing.T) {
	for _, tc := range []struct {
		ipv6, dnsEnabled, aaaa bool
	}{
		{true, true, true},
		{true, true, false},
		{false, true, true},
		{true, false, true},
	} {
		t.Run(fmt.Sprintf("ipv6=%t/dns=%t/aaaa=%t", tc.ipv6, tc.dnsEnabled, tc.aaaa), func(t *testing.T) {
			pair := vpnPair(t)
			profile := sample + fmt.Sprintf(`ipv6: %t
hosts: {dual.invalid: [192.0.2.5, '2001:db8::5']}
dns: {enable: %t, ipv6: %t, use-hosts: true, use-system-hosts: false}
`, tc.ipv6, tc.dnsEnabled, tc.aaaa)
			if err := Start(profile, t.TempDir(), int64(pair[0]), guardFunc(func(int64) bool { return false }), "rule"); err != nil {
				t.Fatal(err)
			}
			if resolver.IsSystemDnsBlacklisted(vpnDNS) != tc.dnsEnabled ||
				resolver.IsSystemDnsBlacklisted(vpnDNS6) != (tc.ipv6 && tc.dnsEnabled) {
				t.Fatal("virtual DNS blacklist differs from the VPN routes")
			}
			if !tc.dnsEnabled {
				if resolver.DefaultService != nil {
					t.Fatal("DNS service active despite dns.enable=false")
				}
				return
			}
			servers := []string{vpnDNS}
			if tc.ipv6 {
				servers = append(servers, vpnDNS6)
			}
			for _, server := range servers {
				a := vpnQuestion(t, pair, server, "dual.invalid", dns.TypeA)
				if len(a.Answer) != 1 || a.Answer[0].(*dns.A).A.String() != "192.0.2.5" {
					t.Fatalf("wrong A response over %s: %v", server, a)
				}
				r := vpnQuestion(t, pair, server, "dual.invalid", dns.TypeAAAA)
				if !tc.ipv6 || !tc.aaaa {
					if len(r.Answer) != 0 {
						t.Fatalf("unexpected AAAA response over %s: %v", server, r)
					}
				} else if len(r.Answer) != 1 || r.Answer[0].(*dns.AAAA).AAAA.String() != "2001:db8::5" {
					t.Fatalf("wrong AAAA response over %s: %v", server, r)
				}
			}
			log := readRequests(t, "dns", 0)
			if log.DNSCount != 2*len(servers) || log.NormalCount != 0 || (*log.Items)[0].QueryType != "AAAA" {
				t.Fatalf("unexpected DNS history: %+v", log)
			}
			Stop()
			if resolver.IsSystemDnsBlacklisted(vpnDNS, vpnDNS6) {
				t.Fatal("virtual DNS blacklist survived Stop")
			}
		})
	}
}

func TestVpnExplicitDNSHijack(t *testing.T) {
	previous := network
	t.Cleanup(func() { network = previous })
	pair := vpnPair(t)
	profile := sample + "hosts: {hijack.invalid: 192.0.2.5}\ndns: {enable: false}\n"
	guard := guardFunc(func(int64) bool { return false })
	for _, enabled := range []bool{false, true} {
		options := fmt.Sprintf(`{"dnsHijack":true,"overrides":{"enabled":%t,"dnsEnabled":"on"}}`, enabled)
		if err := ConfigureNetwork(options); err != nil {
			t.Fatal(err)
		}
		if err := Start(profile, t.TempDir(), int64(pair[0]), guard, "rule"); err != nil {
			t.Fatal(err)
		}
		if !enabled {
			if resolver.DefaultService != nil || len(device.dns) != 0 {
				t.Fatal("DNS hijacking enabled a resolver despite the profile")
			}
		} else {
			answer := vpnQuestion(t, pair, "192.0.2.53", "hijack.invalid", dns.TypeA)
			if len(answer.Answer) != 1 || answer.Answer[0].(*dns.A).A.String() != "192.0.2.5" {
				t.Fatal("explicit resolver did not receive a DNS packet addressed to port 53")
			}
		}
		Stop()
	}
}

func TestVpnLifecycle(t *testing.T) {
	fd := vpnPair(t)[0]
	p := guardFunc(func(int64) bool { return true })
	home := t.TempDir()
	for range 2 {
		if err := Start(sample, home, int64(fd), p, "rule"); err != nil {
			t.Fatal(err)
		}
		if _, err := Validate(sample, home); !errors.Is(err, errRunning) {
			t.Fatal("validation changed a running session")
		}
		if err := SetMode("global"); err != nil || tunnel.Mode() != tunnel.Global {
			t.Fatal("mode switch failed")
		}
		if err := SelectProxy("自动选择", "DIRECT"); err != nil || !strings.Contains(Groups(), `"selected":"DIRECT"`) {
			t.Fatal("selection failed")
		}
		if err := SelectProxy("自动选择", "missing"); err == nil {
			t.Fatal("selected nonexistent node")
		}
		if Stats() != `{"upTotal":0,"downTotal":0}` {
			t.Fatal("unexpected initial counters")
		}
		Stop()
		if _, err := unix.FcntlInt(uintptr(fd), unix.F_GETFD, 0); err != nil {
			t.Fatal("borrowed descriptor was closed")
		}
	}
}

func TestMihomoConnect(t *testing.T) {
	localConnect(t, nil)
}

func localConnect(t *testing.T, checkActive func()) {
	// Terminate CONNECT locally. No traffic leaves the test machine.
	ready := make(chan struct{})
	releaseServer := sync.OnceFunc(func() { close(ready) })
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "CONNECT" || r.Host != "test.invalid:443" {
			t.Errorf("unexpected request %s %s", r.Method, r.Host)
			return
		}
		c, rw, err := w.(http.Hijacker).Hijack()
		if err != nil {
			t.Error(err)
			return
		}
		defer c.Close()
		c.SetDeadline(time.Now().Add(3 * time.Second))
		io.WriteString(c, "HTTP/1.1 200 OK\r\n\r\n")
		b := make([]byte, 4)
		if _, err := io.ReadFull(rw, b); err != nil || string(b) != "ping" {
			t.Error("payload did not reach proxy")
			return
		}
		io.WriteString(c, "pong")
		<-ready
	}))
	defer proxy.Close()
	defer releaseServer()

	_, port, _ := net.SplitHostPort(proxy.Listener.Addr().String())
	profile := fmt.Sprintf("proxies: [{name: Local, type: http, server: 127.0.0.1, port: %s}]", port)
	var protected atomic.Bool
	p := guardFunc(func(fd int64) bool { protected.Store(fd > 0); return true })
	if err := Start(profile, t.TempDir(), int64(vpnPair(t)[0]), p, "rule"); err != nil {
		t.Fatal(err)
	}

	client, inbound := net.Pipe()
	defer client.Close()
	client.SetDeadline(time.Now().Add(3 * time.Second))
	done := make(chan struct{})
	go func() {
		defer close(done)
		tunnel.Tunnel.HandleTCPConn(inbound, &C.Metadata{
			Type: C.TUN, NetWork: C.TCP, SrcIP: netip.MustParseAddr("172.19.0.1"), SrcPort: 45234,
			Host: "test.invalid", DstPort: 443,
		})
	}()
	if _, err := io.WriteString(client, "ping"); err != nil {
		t.Fatal(err)
	}
	reply := make([]byte, 4)
	if _, err := io.ReadFull(client, reply); err != nil || string(reply) != "pong" {
		t.Fatalf("bad proxy response: %q %v", reply, err)
	}
	if checkActive != nil {
		checkActive()
	}
	releaseServer()
	client.Close()
	select {
	case <-done:
	case <-time.After(3 * time.Second):
		t.Fatal("Mihomo connection did not terminate")
	}
	if !protected.Load() || Stats() != `{"upTotal":4,"downTotal":4}` {
		t.Fatalf("protection=%t stats=%s", protected.Load(), Stats())
	}
}
