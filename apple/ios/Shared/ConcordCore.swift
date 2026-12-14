import ConcordHost
import Darwin
import Foundation

/// The packet tunnel extension's outbound sockets already use the underlying network.
private let protectSocket: @convention(c) (UnsafeMutableRawPointer?, Int32) -> Bool = { _, fd in fd >= 0 }
private let resolveUID: @convention(c) (UnsafeMutableRawPointer?, Int32, UnsafePointer<CChar>?, UnsafePointer<CChar>?) -> Int32 = { _, _, _, _ in -1 }
private let resolvePackage: @convention(c) (UnsafeMutableRawPointer?, Int32, UnsafeMutablePointer<UInt8>?, Int) -> Int = { _, _, _, _ in 0 }

private final class ConcordInbox: @unchecked Sendable {
    private let condition = NSCondition()
    private var replies: [UInt64: [String: Any]] = [:]
    private var closed = false
    private var malformed = false
    let events: (([String: Any]) -> Void)?

    init(events: (([String: Any]) -> Void)?) {
        self.events = events
    }

    func receive(_ data: Data) -> Bool {
        guard let envelope = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return false }
        if envelope["method"] as? String == "$/event", let event = envelope["params"] as? [String: Any] {
            events?(event)
            return true
        }
        condition.lock()
        defer { condition.unlock() }
        guard !closed else { return false }
        if let id = envelope["id"] as? NSNumber {
            replies[id.uint64Value] = envelope
        } else {
            malformed = true
        }
        condition.broadcast()
        return true
    }

    func response(to id: UInt64, timeout: TimeInterval) throws -> [String: Any] {
        let deadline = Date(timeIntervalSinceNow: timeout)
        condition.lock()
        defer { condition.unlock() }
        while !closed && !malformed {
            if let reply = replies.removeValue(forKey: id) { return reply }
            guard condition.wait(until: deadline) else { throw BridgeError("Concord 响应超时") }
        }
        throw BridgeError("Concord 会话已关闭或返回了无效的响应")
    }

    func finish() {
        condition.lock()
        closed = true
        condition.broadcast()
        condition.unlock()
    }
}

private let deliver: @convention(c) (UnsafeMutableRawPointer?, UnsafePointer<UInt8>?, Int) -> Bool = { context, bytes, length in
    guard let context, let bytes, length > 0 else { return false }
    return Unmanaged<ConcordInbox>.fromOpaque(context).takeUnretainedValue().receive(Data(bytes: bytes, count: length))
}

private let release: @convention(c) (UnsafeMutableRawPointer?) -> Void = { context in
    guard let context else { return }
    Unmanaged<ConcordInbox>.fromOpaque(context).takeRetainedValue().finish()
}

private final class ConcordSession {
    private let inbox: ConcordInbox
    let handle: UInt64
    private var sequence: UInt64 = 0

    init(events: (([String: Any]) -> Void)? = nil) throws {
        let inbox = ConcordInbox(events: events)
        self.inbox = inbox
        handle = concord_open_callback(deliver, Unmanaged.passRetained(inbox).toOpaque(), release)
        guard handle != 0 else { throw BridgeError("无法打开 Concord 会话") }
        do {
            _ = try call("core.hello", [
                "protocol": ["min": 1, "max": 1],
                "client": ["name": "Lgclash", "version": TunnelFiles.version],
            ])
        } catch {
            concord_close(handle)
            throw error
        }
    }

    deinit { concord_close(handle) }

    func call(_ method: String, _ params: [String: Any] = [:], timeout: TimeInterval = 20) throws -> [String: Any] {
        sequence += 1
        let id = sequence
        try Self.send(handle, ["jsonrpc": "2.0", "id": id, "method": method, "params": params])
        let reply = try inbox.response(to: id, timeout: timeout)
        if let error = reply["error"] as? [String: Any] {
            // Never include a parser excerpt, provider URL or credential in app-facing errors.
            let code = error["code"] as? Int ?? 0
            throw BridgeError("Concord 无法执行 \(method)（\(code)）")
        }
        return reply["result"] as? [String: Any] ?? [:]
    }

    func snapshot(_ method: String) throws -> [String: Any] {
        let response = try call(method, ["credit": 1])
        try Self.notify(handle, "$/cancel", ["id": sequence])
        return response["snapshot"] as? [String: Any] ?? [:]
    }

    static func notify(_ handle: UInt64, _ method: String, _ params: [String: Any]) throws {
        try send(handle, ["jsonrpc": "2.0", "method": method, "params": params])
    }

    private static func send(_ handle: UInt64, _ message: [String: Any]) throws {
        let data = try JSONSerialization.data(withJSONObject: message)
        let sent = data.withUnsafeBytes { concord_send(handle, $0.baseAddress?.assumingMemoryBound(to: UInt8.self), $0.count) }
        guard sent != 0 else { throw BridgeError("Concord 会话已关闭") }
    }
}

private final class ConcordLogBuffer: @unchecked Sendable {
    private let lock = NSLock()
    private var entries: [[String: Any]] = []
    private var session: UInt64 = 0

    func setSession(_ value: UInt64) {
        lock.lock()
        session = value
        lock.unlock()
    }

    func record(_ event: [String: Any]) {
        lock.lock()
        let id = session
        let messages = event["data"] as? [[String: Any]] ?? []
        for item in messages {
            guard let time = item["time"] as? NSNumber, let message = item["text"] as? String else { continue }
            let level = item["level"] as? String ?? "info"
            entries.append(["time": time, "level": level == "warn" ? "warning" : level, "message": message])
        }
        if entries.count > 250 { entries.removeFirst(entries.count - 250) }
        lock.unlock()
        if let sub = event["sub"], id != 0 {
            try? ConcordSession.notify(id, "$/credit", ["sub": sub, "n": 1])
        }
    }

    func read() -> [[String: Any]] {
        lock.lock()
        defer { lock.unlock() }
        return entries
    }
}

/// Serial callers own each instance. The FFI callbacks only touch the locked reply and log buffers.
final class ConcordCore {
    static let revision = "b7828ab3"
    private static let testURL = "https://www.gstatic.com/generate_204"
    private let home: URL
    private let session: ConcordSession
    private let logBuffer = ConcordLogBuffer()
    private var logSession: ConcordSession?

    init(home: URL) throws {
        self.home = home
        guard concord_start(nil, nil) == 0 else { throw BridgeError("无法启动 Concord") }
        try FileManager.default.createDirectory(at: home, withIntermediateDirectories: true)
        let session = try ConcordSession()
        _ = try session.call("core.init", ["home": home.path])
        self.session = session
    }

    func decrypt(_ source: Data, key: String) throws -> Data {
        let path = home.appendingPathComponent("encrypted-\(UUID().uuidString).conf")
        let output = home.appendingPathComponent("decoded-\(UUID().uuidString).conf")
        try writeProtected(source, at: path)
        defer {
            try? FileManager.default.removeItem(at: path)
            try? FileManager.default.removeItem(at: output)
        }
        do {
            _ = try session.call("config.decrypt", ["profile": ["path": path.path],
                                                  "key": key, "output": ["file": output.path]])
            let size = (try FileManager.default.attributesOfItem(atPath: output.path)[.size] as? NSNumber)?.intValue ?? 0
            guard size <= TunnelFiles.configurationLimit else { throw BridgeError("解密后的配置超过 4 MB") }
            return try Data(contentsOf: output)
        } catch {
            throw BridgeError("无法使用提供的 age 私钥解密订阅")
        }
    }

    func validate(_ profile: Data) throws {
        let path = home.appendingPathComponent("profile-\(UUID().uuidString).yaml")
        try writeProtected(profile, at: path)
        defer { try? FileManager.default.removeItem(at: path) }
        let reference = ["profile": ["path": path.path]]
        let validation = try session.call("config.validate", reference)
        guard let issues = validation["issues"] as? [Any], issues.isEmpty else {
            throw BridgeError("Concord 无法解析此订阅的策略组、代理节点或规则")
        }
        let parsed = try session.call("config.read", reference)
        let config = parsed["config"] as? [String: Any]
        if let nodes = config?["proxies"] as? [[String: Any]], !nodes.isEmpty,
           (config?["proxy-providers"] as? [String: Any])?.isEmpty != false {
            let checked = try session.call("validate.proxies", ["proxies": nodes])
            if (checked["issues"] as? [Any])?.count == nodes.count {
                throw BridgeError("该订阅没有 Concord 支持的代理节点")
            }
        }
    }

    func start(_ profile: Data, descriptor: Int32, addresses: [String], dns: [String], mtu: Int) throws {
        var host = ConcordPlatformHost(context: nil, protect: protectSocket, resolve_uid: resolveUID,
                                       resolve_package: resolvePackage, release: nil)
        guard concord_set_platform_host(&host) == 0 else { throw BridgeError("无法初始化 Concord 隧道") }
        do {
            try writeProtected(profile, at: home.appendingPathComponent("config.yaml"))
            _ = try session.call("config.apply", [
                "options": ["mitmCapture": false, "delayTestTimeout": 5000, "testUrl": Self.testURL],
            ], timeout: 35)
            _ = try session.call("traffic.reset")
            let logBuffer = self.logBuffer
            let logSession = try ConcordSession(events: logBuffer.record)
            self.logSession = logSession
            logBuffer.setSession(logSession.handle)
            _ = try logSession.call("log.watch", ["credit": 4])
            let peer = dup(descriptor)
            guard peer >= 0 else { throw BridgeError("无法打开 Concord 数据通道") }
            let handle = concord_adopt_fd(peer)
            guard handle > 0 else { throw BridgeError("Concord 无法接管数据通道") }
            _ = try session.call("tun.start", [
                "source": ["kind": "inherited", "handle": handle],
                "address": addresses, "dns": dns, "mtu": mtu,
            ], timeout: 15)
            let state = try session.snapshot("engine.state")
            let faults = state["faults"] as? [[String: Any]] ?? []
            guard state["state"] as? String == "running",
                  !faults.contains(where: { ["tun", "dns"].contains($0["service"] as? String ?? "") }) else {
                throw BridgeError("Concord 未能启动 VPN 隧道或 DNS")
            }
        } catch {
            stop()
            throw error
        }
    }

    func stop() {
        logSession = nil
        _ = try? session.call("tun.stop", timeout: 5)
        _ = try? session.call("engine.stop", timeout: 5)
        _ = concord_set_platform_host(nil)
    }

    func command(_ action: String, first: String = "", second: String = "") throws -> Any {
        switch action {
        case "proxies":
            let result = try session.call("proxy.groups")
            let nodes = result["nodes"] as? [[String: Any]] ?? []
            let groups = (result["groups"] as? [[String: Any]] ?? []).filter { $0["hidden"] as? Bool != true }
            return ["proxies": (nodes + groups).reduce(into: [String: [String: Any]]()) { entries, proxy in
                if let name = proxy["name"] as? String { entries[name] = proxy }
            }]
        case "connections":
            let counters = try session.snapshot("traffic.watch")
            let snapshot = try session.snapshot("connection.watch")
            let formatter = ISO8601DateFormatter()
            let items = (snapshot["connections"] as? [[String: Any]] ?? []).compactMap { record -> [String: Any]? in
                guard let id = record["id"] as? NSNumber, let start = record["start"] as? NSNumber else { return nil }
                let metadata = ["host": "host", "destinationIp": "destinationIP", "destinationPort": "destinationPort",
                                "network": "network", "inboundType": "type", "sourceIp": "sourceIP"]
                    .reduce(into: [String: Any]()) { $0[$1.value] = record[$1.key] }
                return [
                    "id": id.stringValue,
                    "metadata": metadata,
                    "upload": record["upload"] ?? 0,
                    "download": record["download"] ?? 0,
                    "start": formatter.string(from: Date(timeIntervalSince1970: start.doubleValue / 1000)),
                    "chains": record["chains"] ?? [],
                    "rule": record["rule"] ?? "",
                    "rulePayload": record["rulePayload"] ?? "",
                ]
            }
            return ["connections": items, "uploadTotal": counters["totalUp"] ?? 0, "downloadTotal": counters["totalDown"] ?? 0]
        case "closeConnection":
            if !first.isEmpty {
                guard let id = UInt64(first) else { throw BridgeError("无效的连接标识") }
                _ = try session.call("connection.close", ["ids": [id]])
            } else {
                _ = try session.call("connection.close", ["all": true])
            }
        case "rules":
            let result = try session.call("rule.list")
            let rules = (result["rules"] as? [[String: Any]] ?? []).map { rule in
                ["type": rule["type"] ?? "", "payload": rule["payload"] ?? "", "proxy": rule["target"] ?? ""]
            }
            return ["rules": rules]
        case "selectProxy":
            _ = try session.call("proxy.select", ["group": first, "proxy": second])
        case "testProxy":
            let result = try session.call("delay.test", ["proxy": first, "url": Self.testURL, "timeout": 5000])
            guard let delay = result["value"] as? Int, delay > 0 else { throw BridgeError("节点测速失败或超时") }
            return ["delay": delay]
        case "setMode":
            _ = try session.call("config.patch", ["mode": first])
        case "logs":
            return logBuffer.read()
        default:
            throw BridgeError("不支持的 Concord 操作")
        }
        return NSNull()
    }
}
