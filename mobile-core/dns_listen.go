package mobilecore

import (
	"errors"
	"net"

	"github.com/metacubex/mihomo/component/resolver"
	mdns "github.com/metacubex/mihomo/dns"
	"github.com/miekg/dns"
)

// Only an explicit local override opens a listener. Own both sockets so bind
// errors fail startup and a restart cannot leave a stale DNS service behind.
var localDNS []*dns.Server
var errListen = errors.New("无法启动本机 DNS 监听，请检查地址和端口占用。")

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
	handler := new(mdns.Server)
	handler.SetService(service)
	localDNS = []*dns.Server{
		{Listener: tcp, Handler: handler.TCPHandler()},
		{PacketConn: udp, Handler: handler.UDPHandler()},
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
