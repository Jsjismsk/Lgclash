package mobilecore

import (
	"context"
	"errors"
	"net/netip"

	"github.com/metacubex/gvisor/pkg/tcpip/stack"
	"github.com/metacubex/mihomo/adapter/inbound"
	"github.com/metacubex/mihomo/component/resolver"
	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/listener/sing"
	"github.com/metacubex/mihomo/listener/sing_tun"
	"github.com/metacubex/mihomo/log"
	"github.com/metacubex/mihomo/tunnel"
	tun "github.com/metacubex/sing-tun"
	"golang.org/x/sys/unix"
)

const vpnDNS = "172.19.0.2"

type vpnDevice struct {
	iface tun.Tun
	stack tun.Stack
}

// sing-tun v0.4.30 attaches the reader before installing gVisor's transport
// handlers. Android may already have packets queued. Stage the dispatcher until
// Start returns so even the first packet sees fully initialized handlers.
type packetTun interface {
	tun.Tun
	WritePacket(*stack.PacketBuffer) (int, error)
	NewEndpoint() (stack.LinkEndpoint, stack.NICOptions, error)
}

type stagedTun struct {
	packetTun
	endpoint *stagedEndpoint
}

type stagedEndpoint struct {
	stack.LinkEndpoint
	dispatcher stack.NetworkDispatcher
}

func (t *stagedTun) NewEndpoint() (stack.LinkEndpoint, stack.NICOptions, error) {
	ep, opts, err := t.packetTun.NewEndpoint()
	if err != nil {
		return nil, opts, err
	}
	t.endpoint = &stagedEndpoint{LinkEndpoint: ep}
	return t.endpoint, opts, nil
}

func (e *stagedEndpoint) Attach(dispatcher stack.NetworkDispatcher) {
	if dispatcher == nil {
		e.LinkEndpoint.Attach(nil)
		return
	}
	e.dispatcher = dispatcher
}

// Android owns the routes and supplies an existing TUN. Use Mihomo's packet
// handler directly: its standalone Android listener also needs privileged
// access to /data/system/packages.xml, which VpnService apps don't have.
func openDevice(fd int) (*vpnDevice, error) {
	handler, err := sing.NewListenerHandler(sing.ListenerConfig{
		Tunnel:    tunnel.Tunnel,
		Type:      C.TUN,
		Additions: []inbound.Addition{inbound.WithInName("DEFAULT-TUN")},
	})
	if err != nil {
		return nil, err
	}
	dup, err := unix.FcntlInt(uintptr(fd), unix.F_DUPFD_CLOEXEC, 3)
	if err != nil {
		return nil, err
	}
	opts := tun.Options{
		FileDescriptor:           dup,
		MTU:                      uint32(network.MTU),
		Inet4Address:             []netip.Prefix{netip.MustParsePrefix("172.19.0.1/30")},
		DNSMode:                  tun.DNSModeDisabled,
		Logger:                   log.SingLogger,
		EXP_ProcessorsPerChannel: 1,
	}
	iface, err := tun.New(opts)
	if err != nil {
		_ = unix.Close(dup)
		return nil, err
	}
	// From here on, the interface owns the duplicate.
	packet, ok := iface.(packetTun)
	if !ok {
		_ = iface.Close()
		return nil, errors.New("missing with_gvisor build tag")
	}
	staged := &stagedTun{packetTun: packet}
	stack, err := tun.NewStack("gvisor", tun.StackOptions{
		Context:         context.Background(),
		Tun:             staged,
		TunOptions:      opts,
		UDPTimeout:      sing.UDPTimeout,
		ICMPTimeout:     sing.ICMPTimeout,
		Logger:          log.SingLogger,
		InterfaceFinder: sing_tun.DefaultInterfaceFinder,
		Handler: requestListener{&sing_tun.ListenerHandler{
			ListenerHandler: handler,
			Inet4Address:    opts.Inet4Address,
			DnsAddrPorts:    []netip.AddrPort{netip.MustParseAddrPort(vpnDNS + ":53")},
		}},
	})
	if err != nil {
		_ = iface.Close()
		return nil, err
	}
	if err = stack.Start(); err != nil {
		_ = stack.Close()
		_ = iface.Close()
		return nil, err
	}
	resolver.AddSystemDnsBlacklist(vpnDNS)
	staged.endpoint.LinkEndpoint.Attach(staged.endpoint.dispatcher)
	return &vpnDevice{iface: iface, stack: stack}, nil
}

func (d *vpnDevice) close() {
	_ = d.stack.Close()
	_ = d.iface.Close()
	resolver.RemoveSystemDnsBlacklist(vpnDNS)
}
