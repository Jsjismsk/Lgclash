import Foundation
import NetworkExtension

private struct NetworkPlan: Decodable {
    let address: String
    let prefix: Int
    let address6: String
    let prefix6: Int
    let dns: String
    let dns6: String
    let dnsEnabled: Bool
    let dnsIpv6: Bool
    let ipv6: Bool
    let mtu: Int
    let routes: [String]?

    func settings() throws -> NEPacketTunnelNetworkSettings {
        // A virtual peer is sufficient because the profile may use many proxy endpoints.
        let settings = NEPacketTunnelNetworkSettings(tunnelRemoteAddress: "192.0.2.1")
        let v4 = NEIPv4Settings(addresses: [address], subnetMasks: [try Self.mask(prefix)])
        let v6 = NEIPv6Settings(addresses: [address6], networkPrefixLengths: [NSNumber(value: prefix6)])
        if let routes {
            var ipv4Routes: [NEIPv4Route] = []
            var ipv6Routes: [NEIPv6Route] = []
            for route in routes {
                let parts = route.split(separator: "/", maxSplits: 1)
                guard parts.count == 2, let prefix = Int(parts[1]) else { throw BridgeError("无效的 VPN 路由") }
                let address = String(parts[0])
                if address.contains(":") {
                    guard (0...128).contains(prefix) else { throw BridgeError("无效的 IPv6 路由") }
                    ipv6Routes.append(NEIPv6Route(destinationAddress: address, networkPrefixLength: NSNumber(value: prefix)))
                } else {
                    ipv4Routes.append(NEIPv4Route(destinationAddress: address, subnetMask: try Self.mask(prefix)))
                }
            }
            v4.includedRoutes = ipv4Routes
            v6.includedRoutes = ipv6 ? ipv6Routes : [.default()]
        } else {
            v4.includedRoutes = [.default()]
            v6.includedRoutes = [.default()]
        }
        // Capture IPv6 even when disabled by the profile, then drop those frames
        // at the bridge. Otherwise native IPv6 could escape an IPv4-only proxy.
        settings.ipv4Settings = v4
        settings.ipv6Settings = v6
        if dnsEnabled {
            let resolver = NEDNSSettings(servers: dnsIpv6 ? [dns, dns6] : [dns])
            resolver.matchDomains = [""]
            settings.dnsSettings = resolver
        }
        settings.mtu = NSNumber(value: mtu)
        return settings
    }

    private static func mask(_ bits: Int) throws -> String {
        guard (0...32).contains(bits) else { throw BridgeError("无效的 IPv4 路由") }
        let mask = bits == 0 ? 0 : UInt32.max << (32 - bits)
        return [24, 16, 8, 0].map { String((mask >> $0) & 255) }.joined(separator: ".")
    }
}

final class PacketTunnelProvider: NEPacketTunnelProvider {
    private let queue = DispatchQueue(label: "com.liquidglassproxy.packet-tunnel")
    private var packets: PacketBridge?
    private var pendingStart: ((Error?) -> Void)?
    private var startingID: UUID?
    private var state: TunnelState?

    override func startTunnel(options: [String: NSObject]?, completionHandler: @escaping (Error?) -> Void) {
        queue.async {
            guard self.pendingStart == nil, self.state == nil else {
                completionHandler(BridgeError("VPN 已在运行"))
                return
            }
            self.pendingStart = completionHandler
            let startID = UUID()
            self.startingID = startID
            TunnelFiles.remove("error.json")
            TunnelFiles.remove("state.json")
            do {
                let request = try TunnelFiles.load(TunnelRequest.self, from: "configuration.json")
                let mode = (try? TunnelFiles.load(TunnelMode.self, from: "mode.json")) ?? request.mode
                let plan = try JSONDecoder().decode(NetworkPlan.self, from: AppleCore.networkPlan(request.configuration))
                let settings = try plan.settings()
                let packets = try PacketBridge(flow: self.packetFlow, queue: self.queue, ipv6: plan.ipv6)
                let home = try TunnelFiles.directory().appendingPathComponent("Mihomo", isDirectory: true)
                try self.prepareGeoData(home)
                try AppleCore.start(request.configuration, home: home, descriptor: packets.coreDescriptor, mode: mode)
                self.packets = packets
                self.setTunnelNetworkSettings(settings) { error in
                    self.queue.async {
                        guard self.startingID == startID else { return }
                        if let error {
                            self.finishStart(error)
                            return
                        }
                        let state = TunnelState(mode: mode, startedAt: Int64(Date().timeIntervalSince1970 * 1000))
                        self.state = state
                        try? TunnelFiles.store(state, as: "state.json")
                        self.packets?.start()
                        self.finishStart(nil)
                    }
                }
            } catch {
                self.finishStart(error)
            }
        }
    }

    override func stopTunnel(with reason: NEProviderStopReason, completionHandler: @escaping () -> Void) {
        queue.async {
            if self.pendingStart != nil {
                self.finishStart(BridgeError("VPN 连接已取消"))
            } else {
                self.stopCore()
            }
            completionHandler()
        }
    }

    override func handleAppMessage(_ messageData: Data, completionHandler: ((Data?) -> Void)?) {
        queue.async {
            do {
                guard self.state != nil else { throw BridgeError("VPN 尚未连接") }
                guard let message = try JSONSerialization.jsonObject(with: messageData) as? [String: Any],
                      let action = message["action"] as? String else { throw BridgeError("无效的 VPN 命令") }
                let result: Any
                switch action {
                case "closeConnection":
                    result = try AppleCore.command(action, first: message["id"] as? String ?? "")
                case "selectProxy":
                    let group = message["group"] as? String ?? ""
                    let name = message["name"] as? String ?? ""
                    result = try AppleCore.command(action, first: group, second: name)
                case "testProxy":
                    result = try AppleCore.command(action, first: message["name"] as? String ?? "")
                case "setMode":
                    guard let mode = (message["mode"] as? String).flatMap(TunnelMode.init(rawValue:)),
                          var state = self.state else { throw BridgeError("无效的代理模式") }
                    result = try AppleCore.command(action, first: mode.rawValue)
                    state.mode = mode
                    self.state = state
                    try? TunnelFiles.store(state, as: "state.json")
                    try? TunnelFiles.store(mode, as: "mode.json")
                case "connections", "logs", "proxies", "rules":
                    result = try AppleCore.command(action)
                default:
                    throw BridgeError("不支持的 VPN 命令")
                }
                completionHandler?(try JSONSerialization.data(withJSONObject: ["result": result]))
            } catch {
                completionHandler?(try? JSONSerialization.data(withJSONObject: ["error": error.localizedDescription]))
            }
        }
    }

    private func finishStart(_ error: Error?) {
        startingID = nil
        let callback = pendingStart
        pendingStart = nil
        if let error {
            stopCore()
            try? TunnelFiles.store(error.localizedDescription, as: "error.json")
        }
        callback?(error)
    }

    private func prepareGeoData(_ home: URL) throws {
        let manager = FileManager.default
        try manager.createDirectory(at: home, withIntermediateDirectories: true)
        for file in ["GeoIP.dat", "GeoSite.dat"] {
            let destination = home.appendingPathComponent(file)
            if manager.fileExists(atPath: destination.path) { continue }
            guard let source = Bundle.main.resourceURL?.appendingPathComponent("Geo").appendingPathComponent(file) else {
                throw BridgeError("VPN 地理规则资源缺失")
            }
            let pending = home.appendingPathComponent(file + ".pending")
            try? manager.removeItem(at: pending)
            try manager.copyItem(at: source, to: pending)
            try manager.moveItem(at: pending, to: destination)
        }
    }

    private func stopCore() {
        packets?.stop()
        AppleCore.stop()
        packets = nil
        state = nil
        TunnelFiles.remove("state.json")
    }
}
