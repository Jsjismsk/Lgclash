package mobilecore

import (
	"errors"
	credentials "github.com/metacubex/mihomo/component/auth"
	"net"
	"net/netip"
	"strconv"
	"sync"
	"time"

	"github.com/metacubex/mihomo/adapter/inbound"
	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/listener/auth"
	"github.com/metacubex/mihomo/listener/http"
	"github.com/metacubex/mihomo/tunnel"
)

var systemProxy *systemProxyServer
var errProxyPort = errors.New("无法启动系统代理，请检查端口是否被占用。")

// ReserveProxy binds before Android publishes its proxy hint. A port conflict
// must fail before any apps are directed at someone else's listener. Android
// calls Stop after withdrawing the hint, even if establish or Start fails.
func ReserveProxy() error {
	mu.Lock()
	defer mu.Unlock()
	if active != nil {
		return errRunning
	}
	return reserveProxyLocked()
}

func reserveProxyLocked() error {
	if !network.SystemProxy || systemProxy != nil {
		return nil
	}
	l, err := net.Listen("tcp4", "127.0.0.1:"+strconv.Itoa(network.ProxyPort))
	if err != nil {
		return errProxyPort
	}
	systemProxy = &systemProxyServer{Tunnel: tunnel.Tunnel, listener: l, clients: make(map[net.Conn]struct{})}
	return nil
}

// Use Mihomo's HTTP and CONNECT handler on the pre-bound socket. Track idle
// clients as well as the internal pipes the HTTP transport opens asynchronously:
// neither is necessarily in Mihomo's statistics when the VPN disconnects.
type systemProxyServer struct {
	C.Tunnel
	listener net.Listener
	workers  sync.WaitGroup
	mu       sync.Mutex
	clients  map[net.Conn]struct{}
	network  netip.Prefix
	auth     credentials.AuthStore
	peers    map[netip.Addr]*lanPeer
	relays   map[net.Conn]netip.Addr
}

func (p *systemProxyServer) serve() {
	for {
		c, err := p.listener.Accept()
		if errors.Is(err, net.ErrClosed) {
			return
		}
		if err != nil {
			time.Sleep(100 * time.Millisecond)
			continue
		}
		if p.network.IsValid() && !allowedPeer(p.network, c.RemoteAddr()) {
			_ = c.Close()
			continue
		}
		if !p.track(c) {
			continue
		}
		p.mu.Lock()
		credential := p.auth
		p.mu.Unlock()
		go func() {
			defer p.done(c)
			if credential != nil {
				http.HandleConn(c, p, credential, inbound.WithInName("LAN-HTTP"))
			} else {
				http.HandleConn(c, p, auth.Nil, inbound.WithInName("DEFAULT-HTTP"))
			}
		}()
	}
}

func (p *systemProxyServer) HandleTCPConn(c net.Conn, metadata *C.Metadata) {
	// CONNECT passes the already tracked client through synchronously.
	if metadata.Type != C.HTTPS {
		if !p.track(c) {
			return
		}
		defer p.done(c)
	}
	if p.network.IsValid() {
		if !p.beginPeer(c, metadata.SrcIP.Unmap()) {
			_ = c.Close()
			return
		}
		defer p.endPeer(c)
	}
	p.Tunnel.HandleTCPConn(c, metadata)
}

func (p *systemProxyServer) track(c net.Conn) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.clients == nil {
		_ = c.Close()
		return false
	}
	if p.network.IsValid() {
		if addr, ok := c.RemoteAddr().(*net.TCPAddr); ok {
			peer := p.peers[addr.AddrPort().Addr().Unmap()]
			if len(p.clients) >= 256 || peer != nil && peer.Blocked {
				_ = c.Close()
				return false
			}
		}
	}
	p.clients[c] = struct{}{}
	p.workers.Add(1)
	return true
}

func (p *systemProxyServer) done(c net.Conn) {
	p.mu.Lock()
	delete(p.clients, c)
	p.mu.Unlock()
	p.workers.Done()
}

func (p *systemProxyServer) close() {
	_ = p.listener.Close()
	p.mu.Lock()
	for c := range p.clients {
		_ = c.Close()
	}
	p.clients = nil
	p.mu.Unlock()
	p.workers.Wait()
}
