package mobilecore

import (
	"context"
	"errors"
	"net"
	"net/netip"
	"syscall"

	"github.com/metacubex/mihomo/component/resolver"
	mdns "github.com/metacubex/mihomo/dns"
	"github.com/miekg/dns"
)

// Only an explicit local override opens a listener. Own both sockets so bind
// errors fail startup and a restart cannot leave a stale DNS service behind.
var localDNS []*dns.Server
var errListen = errors.New("无法启动本机 DNS 监听，请检查地址和端口占用。")

// Mihomo's standalone server creates a fresh context for ServeMsg. Bind the
// caller's socket to this request only, keeping Mihomo's UDP truncation and
// error handling. A shared server with a mutable flow would mix up callers.
type localDNSQuery struct {
	resolver.Service
	flow ownerFlow
}

func (q localDNSQuery) ServeMsg(ctx context.Context, msg *dns.Msg) (*dns.Msg, error) {
	return q.Service.ServeMsg(context.WithValue(ctx, dnsFlowKey{}, q.flow), msg)
}

func localDNSHandler(service resolver.Service, protocol int64) dns.Handler {
	return dns.HandlerFunc(func(w dns.ResponseWriter, msg *dns.Msg) {
		// The app is the peer of the local server. From Android's point of
		// view its socket is the local side of the connection.
		type endpoint interface{ AddrPort() netip.AddrPort }
		app, appOK := w.RemoteAddr().(endpoint)
		server, serverOK := w.LocalAddr().(endpoint)
		var handler mdns.Server
		if appOK && serverOK {
			handler.SetService(localDNSQuery{service, ownerFlow{protocol, app.AddrPort(), server.AddrPort()}})
		} else {
			handler.SetService(service)
		}
		if protocol == syscall.IPPROTO_UDP {
			handler.UDPHandler().ServeDNS(w, msg)
		} else {
			handler.TCPHandler().ServeDNS(w, msg)
		}
	})
}

func startDNSListener(address string, service resolver.Service) error {
	if address == "" || service == nil {
		return nil
	}
	tcp, err := net.Listen("tcp", address)
	if err != nil {
		return errListen
	}
	udp, err := net.ListenPacket("udp", address)
	if err != nil {
		_ = tcp.Close()
		return errListen
	}
	localDNS = []*dns.Server{
		{Listener: tcp, Handler: localDNSHandler(service, syscall.IPPROTO_TCP)},
		{PacketConn: udp, Handler: localDNSHandler(service, syscall.IPPROTO_UDP)},
	}
	for _, server := range localDNS {
		ready := make(chan error, 1)
		server.NotifyStartedFunc = func() { ready <- nil }
		go func() { ready <- server.ActivateAndServe() }()
		if err := <-ready; err != nil {
			_ = tcp.Close()
			_ = udp.Close()
			stopDNSListener()
			return errListen
		}
	}
	return nil
}

func stopDNSListener() {
	for _, server := range localDNS {
		_ = server.Shutdown()
	}
	localDNS = nil
}
