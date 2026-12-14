import Foundation
import NetworkExtension

@MainActor
final class TunnelController {
    private var manager: NETunnelProviderManager?
    private var transitionInProgress = false
    private var lastError: String?

    private var providerID: String { (Bundle.main.bundleIdentifier ?? "com.liquidglassproxy.apple.ios") + ".PacketTunnel" }

    func status() async throws -> [String: Any] {
        #if targetEnvironment(simulator)
        return ["platform": "ios", "running": false, "systemProxy": false, "version": "Concord \(ConcordCore.revision)"]
        #else
        let connection = try await existingManager()?.connection
        let running = connection?.status == .connected || connection?.status == .reasserting
        var result: [String: Any] = ["platform": "ios", "running": running,
                                     "systemProxy": false, "version": "Concord \(ConcordCore.revision)"]
        if running, let state = try? TunnelFiles.load(TunnelState.self, from: "state.json") {
            result["mode"] = state.mode.rawValue
            result["startedAt"] = state.startedAt
        } else if running, let date = connection?.connectedDate {
            result["startedAt"] = Int64(date.timeIntervalSince1970 * 1000)
        } else if let error = lastError ?? (try? TunnelFiles.load(String.self, from: "error.json")) {
            result["error"] = error
        }
        return result
        #endif
    }

    func start(configuration: String, mode: TunnelMode) async throws -> [String: Any] {
        guard !transitionInProgress else { throw BridgeError("正在调整 VPN 连接") }
        #if targetEnvironment(simulator)
        throw BridgeError("iOS VPN 需要在已签名的 iPhone 或 iPad 真机上运行")
        #else
        transitionInProgress = true
        defer { transitionInProgress = false }
        lastError = nil
        TunnelFiles.remove("error.json")
        do {
            let normalized = try AppleProfile.normalize(configuration)
            _ = try AppleProfile.networkPlan(normalized)
            let manager = try await existingManager() ?? NETunnelProviderManager()
            if !manager.isEnabled || manager.protocolConfiguration == nil {
                let configuration = NETunnelProviderProtocol()
                configuration.providerBundleIdentifier = providerID
                configuration.serverAddress = "Lgclash"
                manager.localizedDescription = "Lgclash"
                manager.protocolConfiguration = configuration
                manager.isEnabled = true
                try await manager.saveToPreferences()
                try await manager.loadFromPreferences()
            }
            self.manager = manager
            guard let session = manager.connection as? NETunnelProviderSession else {
                throw BridgeError("系统 VPN 会话不可用")
            }
            if session.status != .disconnected && session.status != .invalid {
                session.stopTunnel()
                try await waitForStop(session)
            }
            try TunnelFiles.store(TunnelRequest(configuration: normalized, mode: mode), as: "configuration.json")
            TunnelFiles.remove("mode.json")
            try session.startTunnel(options: nil)
            try await waitForStart(session)
            return try await status()
        } catch {
            lastError = error.localizedDescription
            throw error
        }
        #endif
    }

    func stop() async throws -> [String: Any] {
        #if targetEnvironment(simulator)
        return try await status()
        #else
        guard !transitionInProgress else { throw BridgeError("正在调整 VPN 连接") }
        transitionInProgress = true
        defer { transitionInProgress = false }
        if let session = try await existingManager()?.connection as? NETunnelProviderSession,
           session.status != .disconnected && session.status != .invalid {
            session.stopTunnel()
            try await waitForStop(session)
        }
        lastError = nil
        TunnelFiles.remove("error.json")
        return try await status()
        #endif
    }

    func command(_ message: [String: Any]) async throws -> Any {
        guard let session = try await existingManager()?.connection as? NETunnelProviderSession,
              session.status == .connected || session.status == .reasserting else {
            throw BridgeError("VPN 尚未连接")
        }
        let data = try JSONSerialization.data(withJSONObject: message)
        let response = try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Data, Error>) in
            let reply = ProviderReply(continuation)
            DispatchQueue.global().asyncAfter(deadline: .now() + 20) {
                reply.finish(.failure(BridgeError("VPN 内核响应超时")))
            }
            do {
                try session.sendProviderMessage(data) { response in
                    if let response {
                        reply.finish(.success(response))
                    } else {
                        reply.finish(.failure(BridgeError("VPN 内核未返回结果")))
                    }
                }
            } catch {
                reply.finish(.failure(error))
            }
        }
        guard let body = try JSONSerialization.jsonObject(with: response) as? [String: Any] else {
            throw BridgeError("VPN 内核返回了无效的结果")
        }
        if let error = body["error"] as? String { throw BridgeError(error) }
        return body["result"] ?? NSNull()
    }

    private func existingManager() async throws -> NETunnelProviderManager? {
        if let manager, manager.connection.status != .invalid { return manager }
        let providerID = providerID
        let managers = try await NETunnelProviderManager.loadAllFromPreferences()
        let selected = managers.first {
            ($0.protocolConfiguration as? NETunnelProviderProtocol)?.providerBundleIdentifier == providerID
        }
        manager = selected
        return selected
    }

    private func waitForStart(_ session: NETunnelProviderSession) async throws {
        let clock = ContinuousClock()
        let initial = clock.now
        var seenStarting = false
        while clock.now < initial + .seconds(45) {
            switch session.status {
            case .connected, .reasserting:
                return
            case .connecting, .disconnecting:
                seenStarting = true
            case .disconnected, .invalid:
                if let error = try? TunnelFiles.load(String.self, from: "error.json") { throw BridgeError(error) }
                if seenStarting || clock.now > initial + .seconds(3) {
                    try await session.fetchLastDisconnectError()
                    throw BridgeError("VPN 未能启动，请检查系统 VPN 设置和签名权限")
                }
            @unknown default:
                break
            }
            try await Task.sleep(for: .milliseconds(200))
        }
        session.stopTunnel()
        try? await waitForStop(session)
        throw BridgeError("VPN 启动超时")
    }

    private func waitForStop(_ session: NETunnelProviderSession) async throws {
        let clock = ContinuousClock()
        let deadline = clock.now + .seconds(12)
        while session.status != .disconnected && session.status != .invalid {
            guard clock.now < deadline else { throw BridgeError("VPN 断开超时") }
            try await Task.sleep(for: .milliseconds(150))
        }
    }
}

private final class ProviderReply: @unchecked Sendable {
    private let lock = NSLock()
    private var continuation: CheckedContinuation<Data, Error>?

    init(_ continuation: CheckedContinuation<Data, Error>) { self.continuation = continuation }

    func finish(_ result: Result<Data, Error>) {
        lock.lock()
        let callback = continuation
        continuation = nil
        lock.unlock()
        callback?.resume(with: result)
    }
}
