package mobilecore

import (
	"crypto/rand"
	"encoding/base32"
	"encoding/json"
	"errors"
	"net"
	"net/netip"
	"slices"
	"strconv"
	"sync"

	"github.com/metacubex/mihomo/component/auth"
	store "github.com/metacubex/mihomo/listener/auth"
	"github.com/metacubex/mihomo/tunnel"
)

// A dedicated HTTP/CONNECT listener never changes the device's loopback
// proxy, DNS sockets or controller. No LAN configuration comes from YAML.
var sharing struct {
	sync.Mutex
	server *systemProxyServer
	info   lanState
}

type lanState struct {
	Addresses []string `json:"addresses"`
	Address   string   `json:"address,omitempty"`
	Port      int      `json:"port,omitempty"`
	Username  string   `json:"username,omitempty"`
	Password  string   `json:"password,omitempty"`
}

var errShare = errors.New("请连接可信的局域网，检查所选地址、端口及局域网权限")

func privateNetwork(address string) (netip.Prefix, bool) {
	subnet, err := netip.ParsePrefix(address)
	ip := subnet.Addr()
	if err != nil || !ip.Is4() || !ip.IsPrivate() || subnet.Bits() < 8 || subnet.Bits() > 30 {
		return netip.Prefix{}, false
	}
	return subnet, true
}

func allowedPeer(network netip.Prefix, remote net.Addr) bool {
	peer, ok := remote.(*net.TCPAddr)
	if !ok {
		return false
	}
	ip := peer.AddrPort().Addr().Unmap()
	return ip.Is4() && ip.IsPrivate() && network.Contains(ip)
}

func stopShareLocked() {
	if sharing.server != nil {
		sharing.server.close()
		sharing.server = nil
	}
	sharing.info = lanState{}
}

func CloseSharing() {
	sharing.Lock()
	defer sharing.Unlock()
	stopShareLocked()
}

// Android supplies only physical Wi-Fi or Ethernet links from ConnectivityManager.
func AndroidSharing(action, address string, port int64, addresses string) (string, error) {
	mu.Lock()
	defer mu.Unlock()
	if active == nil && action == "start" {
		return "", errStopped
	}
	var candidates []string
	if json.Unmarshal([]byte(addresses), &candidates) != nil || port < 0 || port > 65535 {
		return "", errShare
	}
	return sharingAction(action, address, int(port), candidates)
}

// DesktopSharing is called only on the protected loopback controller of the
// running core. Do not include utun, point-to-point, loopback or public links.
func DesktopSharing(action, address string, port int) (string, error) {
	var results []string
	interfaces, _ := net.Interfaces()
	for _, link := range interfaces {
		if link.Flags&net.FlagUp == 0 || link.Flags&(net.FlagLoopback|net.FlagPointToPoint) != 0 ||
			len(link.Name) < 3 || link.Name[:2] != "en" {
			continue
		}
		addrs, _ := link.Addrs()
		for _, item := range addrs {
			results = append(results, item.String())
		}
	}
	return sharingAction(action, address, port, results)
}

func sharingAction(action, address string, port int, candidates []string) (string, error) {
	sharing.Lock()
	defer sharing.Unlock()
	addresses := []string{}
	for _, value := range candidates {
		if p, ok := privateNetwork(value); ok && !slices.Contains(addresses, p.String()) {
			addresses = append(addresses, p.String())
		}
	}
	slices.Sort(addresses)
	if sharing.server != nil && !slices.Contains(addresses, sharing.info.Address) {
		stopShareLocked()
	}
	switch action {
	case "status":
	case "start":
		subnet, ok := privateNetwork(address)
		if !ok || !slices.Contains(addresses, address) || port < 1024 || port > 65535 || sharing.server != nil {
			return "", errShare
		}
		var key [10]byte
		if _, err := rand.Read(key[:]); err != nil {
			return "", errShare
		}
		user := auth.AuthUser{User: "lgclash", Pass: base32.StdEncoding.EncodeToString(key[:])}
		ln, err := net.Listen("tcp4", net.JoinHostPort(subnet.Addr().String(), strconv.Itoa(port)))
		if err != nil {
			return "", errShare
		}
		sharing.info = lanState{Address: address, Port: port, Username: user.User, Password: user.Pass}
		sharing.server = &systemProxyServer{Tunnel: tunnel.Tunnel, listener: ln, clients: make(map[net.Conn]struct{}),
			network: subnet, auth: store.NewAuthStore(auth.NewAuthenticator([]auth.AuthUser{user}))}
		go sharing.server.serve()
	case "stop":
		stopShareLocked()
	default:
		return "", errShare
	}
	sharing.info.Addresses = addresses
	out, err := json.Marshal(sharing.info)
	return string(out), err
}
