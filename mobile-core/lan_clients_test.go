package mobilecore

import (
	"github.com/metacubex/mihomo/component/auth"
	"net"
	"net/netip"
	"testing"
	"time"
)

func TestShareClientControls(t *testing.T) {
	a, ac := net.Pipe()
	b, bc := net.Pipe()
	defer ac.Close()
	defer bc.Close()
	server := &systemProxyServer{network: netip.MustParsePrefix("192.168.12.7/24"), clients: map[net.Conn]struct{}{a: {}, b: {}}, peers: map[netip.Addr]*lanPeer{}, relays: map[net.Conn]netip.Addr{}}
	left := netip.MustParseAddr("192.168.12.45")
	right := netip.MustParseAddr("192.168.12.46")
	foreign := netip.MustParseAddr("192.168.22.7")
	if server.beginPeer(a, foreign) || !server.beginPeer(a, left) || !server.beginPeer(b, right) {
		t.Fatal("subnet mismatch")
	}
	snapshot := server.peerSnapshot()
	if len(snapshot) != 2 || snapshot[0].Active != 1 || snapshot[1].Active != 1 {
		t.Fatal("missing users")
	}
	if server.restrict(foreign, true) || !server.restrict(left, true) {
		t.Fatal("blocked unknown address")
	}
	_ = ac.SetReadDeadline(time.Now().Add(time.Second))
	if _, err := ac.Read(make([]byte, 1)); err == nil {
		t.Fatal("blocked peer stayed connected")
	}
	server.endPeer(a)
	if server.beginPeer(a, left) {
		t.Fatal("block ignored")
	}
	if server.peers[right].Blocked || server.peers[right].Active != 1 {
		t.Fatal("unrelated client affected")
	}
	if !server.restrict(left, false) || server.peers[left].Blocked {
		t.Fatal("failed unblock")
	}
	server.rotateUser(auth.AuthUser{User: "test", Pass: "new"})
	if !server.auth.Authenticator().Verify("test", "new") {
		t.Fatal("rotation failed")
	}
	_ = bc.SetReadDeadline(time.Now().Add(time.Second))
	if _, err := bc.Read(make([]byte, 1)); err == nil {
		t.Fatal("rotation did not disconnect")
	}
	server.endPeer(b)
	if server.peers[right].Active != 0 || snapshot[1].Active != 1 {
		t.Fatal("snapshot is not independent")
	}
}
