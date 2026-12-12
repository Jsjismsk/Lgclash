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
	"github.com/metacubex/gvisor/pkg/tcpip/header"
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

func vpnA(t *testing.T, pair [2]int, host string) netip.Addr {
	t.Helper()
	// Exercise the TUN read loop, gVisor, and the embedded DNS handler. On
	// macOS utun frames also have a four-byte address family prefix.
	query := new(dns.Msg).SetQuestion(dns.Fqdn(host), dns.TypeA)
	body, err := query.Pack()
	if err != nil {
		t.Fatal(err)
	}
	prefix := 0
	if runtime.GOOS == "darwin" {
		prefix = 4
	}
	packet := make([]byte, prefix+header.IPv4MinimumSize+header.UDPMinimumSize+len(body))
	if prefix > 0 {
		binary.BigEndian.PutUint32(packet, unix.AF_INET)
	}
	ip := header.IPv4(packet[prefix:])
	ip.Encode(&header.IPv4Fields{
		TotalLength: uint16(len(ip)), TTL: 64, Protocol: unix.IPPROTO_UDP,
		SrcAddr: tcpip.AddrFrom4([4]byte{172, 19, 0, 1}),
		DstAddr: tcpip.AddrFrom4([4]byte{172, 19, 0, 2}),
	})
	ip.SetChecksum(^ip.CalculateChecksum())
	udp := header.UDP(ip.Payload())
	udp.Encode(&header.UDPFields{SrcPort: 41000, DstPort: 53, Length: uint16(len(udp))})
	copy(udp.Payload(), body)
	if _, err := unix.Write(pair[1], packet); err != nil {
		t.Fatal(err)
	}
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
	answer := new(dns.Msg)
	if err := answer.Unpack(header.UDP(header.IPv4(response[prefix:n]).Payload()).Payload()); err != nil {
		t.Fatal(err)
	}
	if answer.Id != query.Id || answer.Rcode != dns.RcodeSuccess || len(answer.Answer) != 1 {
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
	if (*log.Items)[0].UID != 0 || next.Items == nil || len(*next.Items) != 1 {
		t.Fatal("DNS response did not precede its late owner result")
	}
	e := (*next.Items)[0]
	if e.UID != 10123 || e.Host != "test.invalid" || e.QueryType != "A" || e.Status != "NOERROR" || len(e.Answers) != 1 || e.Answers[0] != "192.0.2.5" {
		t.Fatalf("unexpected DNS record: %+v", e)
	}
	Stop()
	stopped := readRequests(t, "dns", log.Revision)
	if stopped.Running || stopped.DNSCount != 0 || len(*stopped.Items) != 0 {
		t.Fatal("DNS history survived stop")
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
