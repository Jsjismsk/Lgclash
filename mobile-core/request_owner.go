package mobilecore

import (
	"context"
	"net"
	"net/netip"
	"sync/atomic"
	"syscall"

	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/listener/sing_tun"
	"github.com/metacubex/sing/common/buf"
	M "github.com/metacubex/sing/common/metadata"
	N "github.com/metacubex/sing/common/network"
)

// ConnectionOwner is Android's getConnectionOwnerUid for the original app
// socket. No hostname, packet content, rule, or proxy destination crosses JNI.
type ConnectionOwner interface {
	Lookup(protocol int64, localIP []byte, localPort int64, remoteIP []byte, remotePort int64) int64
}

var ownerLookup atomic.Pointer[ConnectionOwner]

// SetConnectionOwner installs the app-scoped platform lookup, if supported.
func SetConnectionOwner(owner ConnectionOwner) {
	if owner == nil {
		ownerLookup.Store(nil)
		return
	}
	ownerLookup.Store(&owner)
}

type ownerFlow struct {
	protocol      int64
	local, remote netip.AddrPort
}

// Do not queue stale tuples behind Binder calls. Keep a small reserve for
// short-lived DNS sockets when ordinary flows are using the shared slots.
var ownerSlots = make(chan struct{}, 16)
var dnsOwnerReserve = make(chan struct{}, 4)

func (f ownerFlow) startLookup() *atomic.Int64 {
	return f.lookup(nil)
}

// The result is 0 while pending, -1 on a completed miss, or a positive UID.
// Only DNS passes a completion signal for its bounded reply window.
func (f ownerFlow) lookup(done chan<- struct{}) *atomic.Int64 {
	owner := ownerLookup.Load()
	if owner == nil || !f.local.IsValid() || !f.remote.IsValid() || f.local.Port() == 0 || f.remote.Port() == 0 {
		return nil
	}
	slots := ownerSlots
	select {
	case slots <- struct{}{}:
	default:
		if done == nil {
			return nil
		}
		slots = dnsOwnerReserve
		select {
		case slots <- struct{}{}:
		default:
			return nil
		}
	}

	// Dispatch immediately, while even a cached DNS answer's socket is alive.
	// The relay resumes at dispatch, never waiting for the Android Binder call.
	// Each lookup owns one result cell, never a reusable tuple or history slot.
	result := new(atomic.Int64)
	started := make(chan struct{})
	go func() {
		defer func() { <-slots }()
		if done != nil {
			defer close(done)
		}
		local, remote := f.local.Addr().Unmap().AsSlice(), f.remote.Addr().Unmap().AsSlice()
		close(started)
		uid := (*owner).Lookup(f.protocol, local, int64(f.local.Port()), remote, int64(f.remote.Port()))
		if uid > 0 && uid <= 1<<31-1 {
			result.Store(uid)
		} else {
			result.Store(-1)
		}
	}()
	<-started
	return result
}

func flowOwner(m *C.Metadata) *atomic.Int64 {
	flow := ownerFlow{local: m.SourceAddrPort(), remote: m.AddrPort()}
	switch m.Type {
	case C.TUN:
	case C.HTTP, C.HTTPS:
		// The app connects to our loopback listener, not to the URL's host.
		flow.remote = netip.AddrPortFrom(m.InIP, m.InPort)
	default:
		return nil
	}
	switch m.NetWork {
	case C.TCP:
		flow.protocol = syscall.IPPROTO_TCP
	case C.UDP:
		flow.protocol = syscall.IPPROTO_UDP
	default:
		return nil
	}
	return flow.startLookup()
}

// TUN DNS bypasses the normal tunnel. Carry its exact tuple through the
// existing TCP/UDP relay context, never by matching domains or DNS IDs.
type requestListener struct{ *sing_tun.ListenerHandler }
type dnsFlowKey struct{}

func (l requestListener) dnsContext(ctx context.Context, protocol int64, m M.Metadata) context.Context {
	if !l.ShouldHijackDns(m.Destination.AddrPort()) {
		return ctx
	}
	return context.WithValue(ctx, dnsFlowKey{}, ownerFlow{protocol, m.Source.AddrPort(), m.Destination.AddrPort()})
}

func (l requestListener) NewConnection(ctx context.Context, conn net.Conn, m M.Metadata) error {
	return l.ListenerHandler.NewConnection(l.dnsContext(ctx, syscall.IPPROTO_TCP, m), conn, m)
}

func (l requestListener) NewPacket(ctx context.Context, key netip.AddrPort, packet *buf.Buffer, m M.Metadata, init func(N.PacketConn) N.PacketWriter) {
	l.ListenerHandler.NewPacket(l.dnsContext(ctx, syscall.IPPROTO_UDP, m), key, packet, m, init)
}
