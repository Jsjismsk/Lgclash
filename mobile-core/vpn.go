package mobilecore

import (
	"context"
	"errors"
	"net/netip"
	"sync"

	"github.com/metacubex/gvisor/pkg/tcpip/stack"
	"github.com/metacubex/mihomo/adapter/inbound"
	"github.com/metacubex/mihomo/component/resolver"
	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/listener/sing"
	"github.com/metacubex/mihomo/listener/sing_tun"
	"github.com/metacubex/mihomo/log"
	"github.com/metacubex/mihomo/tunnel"
	tun "github.com/metacubex/sing-tun"
	"github.com/miekg/dns"
	"golang.org/x/sys/unix"
)

const (
	vpnAddr    = "172.19.0.1"
	vpnPrefix  = 30
	vpnDNS     = "172.19.0.2"
	vpnAddr6   = "fdfe:dcba:9876::1"
	vpnPrefix6 = 126
	vpnDNS6    = "fdfe:dcba:9876::2"
)

type vpnDevice struct {
	iface tun.Tun
	stack tun.Stack
	dns   []string
	queue *ownedQueue
}

// Mihomo checks dns.ipv6 at the upstream resolver, after the hosts and
// Fake-IP middleware. Apply the same AAAA policy before those shortcuts.
type ipv4AnswersOnly struct{ resolver.Service }

func (s ipv4AnswersOnly) ServeMsg(ctx context.Context, msg *dns.Msg) (*dns.Msg, error) {
	if len(msg.Question) == 0 || msg.Question[0].Qtype != dns.TypeAAAA {
		return s.Service.ServeMsg(ctx, msg)
	}
	reply := new(dns.Msg).SetReply(msg)
	reply.Authoritative, reply.RecursionAvailable = true, true
	if opt := msg.IsEdns0(); opt != nil {
		reply.SetEdns0(1232, opt.Do()) // match Mihomo's advertised UDP size
	}
	return reply, nil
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
	queue    *ownedQueue
}

// sing-tun calls Stack.Close without Stack.Wait. A native endpoint can
// allocate a FIFO whose dispatcher only exits after its own Close. Retain
// ownership across failed starts as well as normal VPN shutdown.
type ownedQueue struct {
	stack.QueueingDiscipline
	once sync.Once
}

func (q *ownedQueue) Close() {
	if q != nil {
		q.once.Do(q.QueueingDiscipline.Close)
	}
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
	if opts.QDisc != nil {
		t.queue = &ownedQueue{QueueingDiscipline: opts.QDisc}
		opts.QDisc = t.queue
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
func openDevice(fd int, ipv6 bool, mtu int, dnsEnabled bool, settings networkOptions) (*vpnDevice, error) {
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
		MTU:                      uint32(mtu),
		Inet4Address:             []netip.Prefix{netip.PrefixFrom(netip.MustParseAddr(vpnAddr), vpnPrefix)},
		DNSMode:                  tun.DNSModeDisabled,
		Logger:                   log.SingLogger,
		EXP_ProcessorsPerChannel: 1,
	}
	// Both families share one descriptor and one stack. The transport of a
	// DNS packet is independent of whether its question asks for A or AAAA.
	if ipv6 {
		opts.Inet6Address = []netip.Prefix{netip.PrefixFrom(netip.MustParseAddr(vpnAddr6), vpnPrefix6)}
	}
	var servers []string
	if dnsEnabled {
		servers = append(servers, vpnDNS)
		if ipv6 {
			servers = append(servers, vpnDNS6)
		}
	}
	targets := make([]netip.AddrPort, len(servers))
	for i, ip := range servers {
		targets[i] = netip.AddrPortFrom(netip.MustParseAddr(ip), 53)
	}
	if dnsEnabled && settings.DNSHijack {
		targets = append(targets, netip.AddrPortFrom(netip.IPv4Unspecified(), 53))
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
	driver := settings.TunStack
	if driver == "" {
		driver = "gvisor"
	}
	var input tun.Tun = iface
	if driver == "gvisor" {
		input = staged
	}
	stack, err := tun.NewStack(driver, tun.StackOptions{
		Context:              context.Background(),
		Tun:                  input,
		TCPCongestionControl: settings.CongestionControl,
		TunOptions:           opts,
		UDPTimeout:           sing.UDPTimeout,
		ICMPTimeout:          sing.ICMPTimeout,
		Logger:               log.SingLogger,
		InterfaceFinder:      sing_tun.DefaultInterfaceFinder,
		Handler: requestListener{&sing_tun.ListenerHandler{
			ListenerHandler: handler,
			Inet4Address:    opts.Inet4Address,
			Inet6Address:    opts.Inet6Address,
			DnsAddrPorts:    targets,
		}},
	})
	if err != nil {
		_ = iface.Close()
		return nil, err
	}
	if err = stack.Start(); err != nil {
		_ = stack.Close()
		staged.queue.Close()
		_ = iface.Close()
		return nil, err
	}
	resolver.AddSystemDnsBlacklist(servers...)
	if staged.endpoint != nil {
		staged.endpoint.LinkEndpoint.Attach(staged.endpoint.dispatcher)
	}
	return &vpnDevice{iface: iface, stack: stack, dns: servers, queue: staged.queue}, nil
}

func (d *vpnDevice) close() {
	_ = d.stack.Close()
	d.queue.Close()
	_ = d.iface.Close()
	resolver.RemoveSystemDnsBlacklist(d.dns...)
}
