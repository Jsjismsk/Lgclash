import Darwin
import Foundation

private enum RoutingMode: String {
    case rule, global, direct
}

@MainActor
final class MacProxyRuntime {
    private let storage: PrivateStorage
    private let systemProxy: MacSystemProxy
    private var child: CoreProcess?
    private var probes: ProbeSession?
    private var state = "disconnected"
    private var mode: RoutingMode = .rule
    private var mixedPort = 7897
    private var startedAt: Double?
    private var limitWatcher: Task<Void, Never>?
    private var stoppedBy: String?
    private var lastError: String?
    private var entries: [[String: Any]] = []
    private var coreVersion = "Mihomo v1.19.35"
    private var managingService = false
    private let controller: URLSession
    private let latencyController: URLSession

    init(storage: PrivateStorage) {
        self.storage = storage
        self.systemProxy = MacSystemProxy(snapshot: storage.proxySnapshot)
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 10
        config.connectionProxyDictionary = ["HTTPEnable": 0, "HTTPSEnable": 0, "SOCKSEnable": 0,
                                            "ProxyAutoConfigEnable": 0, "ProxyAutoDiscoveryEnable": 0]
        controller = URLSession(configuration: config, delegate: ControllerRedirect(), delegateQueue: nil)
        // Match the UI's probe queue without starving control or traffic requests.
        config.httpMaximumConnectionsPerHost = 20
        latencyController = URLSession(configuration: config, delegate: ControllerRedirect(), delegateQueue: nil)
        do {
            try systemProxy.restore(interactive: false)
        } catch {
            lastError = "上次退出后未恢复系统代理。请关闭系统代理以恢复之前的设置。"
        }
    }

    var status: [String: Any] {
        var result: [String: Any] = [
            "platform": "macos",
            "running": state == "connected" && child?.process.isRunning == true,
            "state": state,
            "mixedPort": mixedPort,
            "systemProxy": systemProxy.enabled,
            "tunService": MacTunService.state.rawValue,
            "tunConflict": child?.tun != true && MacTunService.otherFakeIPTunnel,
            "tun": state == "connected" && child?.process.isRunning == true && child?.tun == true,
            "mode": mode.rawValue,
            "version": coreVersion,
        ]
        result["startedAt"] = startedAt
        result["stoppedBy"] = stoppedBy
        result["error"] = lastError
        result["routeWarning"] = child?.routeWarning
        return result
    }

    func manageTunService(remove: Bool) async throws -> [String: Any] {
        guard !managingService, state != "connecting", state != "disconnecting", child?.tun != true else {
            throw MacError("请先断开 TUN，再管理服务。")
        }
        managingService = true
        defer { managingService = false }
        try await MacTunService.manage(remove: remove)
        return status
    }

    func start(_ args: [String: Any]) async throws -> [String: Any] {
        guard child == nil, !managingService, state != "disconnecting" else { throw MacError("代理正在运行或切换。") }
        guard let config = args["config"] as? String else { throw MacError("请选择一个代理配置。") }
        let data = Data(config.utf8)
        _ = try profileText(data)
        let port = args["mixedPort"] as? Int ?? 7897
        guard (1024...65535).contains(port) else { throw MacError("代理端口必须在 1024 至 65535 之间。") }
        guard let selectedMode = RoutingMode(rawValue: args["mode"] as? String ?? mode.rawValue) else {
            throw MacError("未知的代理模式。")
        }
        let tun = args["tun"] as? Bool == true
        if tun && MacTunService.otherFakeIPTunnel {
            throw MacError("其他代理正在使用虚拟网卡，请先关闭它的 TUN 模式。")
        }
        if tun {
            switch MacTunService.state {
            case .ready: break
            case .approval: throw MacTunService.approvalError
            case .missing, .repair: throw MacError("无法连接 TUN 服务，请在设置中检查或修复服务。")
            }
        }
        let binary = try coreBinary()
        let run = CoreProcess()
        run.selection = MacProxySelections(storage: storage, profileID: args["profileId"] as? String)
        if let group = args["failoverGroup"] as? String, group.utf8.count <= 1024, !group.utf8.contains(0) {
            run.failoverGroup = group
        }
        state = "connecting"
        mixedPort = port
        mode = selectedMode
        lastError = nil
        entries = []
        child = run
        do {
            if let previous = takeProbes() {
                await previous.stop()
                guard child === run else { throw MacError("连接已取消。") }
            }
            try run.launch(binary: binary, home: storage.coreDirectory, config: data, port: port, tun: tun,
                           mode: selectedMode, receive: { [weak self, weak run] events in
                guard let self, let run, self.child === run else { return }
                self.receive(events, from: run)
            }, exit: { [weak self, weak run] in
                guard let self, let run, self.child === run, self.state == "connected" else { return }
                self.unexpectedExit(run)
            })
            try await run.waitUntilReady()
            guard child === run else { throw MacError("连接已取消。") }
            guard tun == run.tun else { throw MacError("Mihomo 未确认 TUN 网卡已启动。") }
            _ = try await api("GET", "/version", run: run)
            guard child === run, run.process.isRunning else { throw MacError("连接已取消。") }
            if args["systemProxy"] as? Bool == true { try systemProxy.enable(port: port) }
            state = "connected"
            stoppedBy = nil
            startedAt = Date().timeIntervalSince1970 * 1000
            return status
        } catch {
            if child === run, state == "connecting" {
                try? systemProxy.restore(interactive: false)
                child = nil
                state = "error"
                lastError = error.localizedDescription
                await run.stop()
            }
            throw error
        }
    }

    func stop(interactive: Bool = true) async throws -> [String: Any] {
        guard state != "disconnecting" else { return status }
        do {
            try systemProxy.restore(interactive: interactive)
        } catch {
            lastError = error.localizedDescription
            throw error
        }
        limitWatcher?.cancel()
        limitWatcher = nil
        let run = child
        child = nil
        state = "disconnecting"
        startedAt = nil
        lastError = nil
        await takeProbes()?.stop()
        await run?.stop()
        state = "disconnected"
        return status
    }

    func setMode(_ value: String) async throws -> [String: Any] {
        guard let next = RoutingMode(rawValue: value) else { throw MacError("未知的代理模式。") }
        if let run = child {
            guard state == "connected" else { throw MacError("代理正在切换。") }
            _ = try await api("PATCH", "/configs", run: run, body: ["mode": next.rawValue])
            guard child === run else { throw MacError("代理已断开。") }
        }
        mode = next
        return status
    }

    func setSystemProxy(_ enabled: Bool) throws -> [String: Any] {
        if enabled {
            guard state == "connected", child?.process.isRunning == true else {
                throw MacError("请先启动代理。")
            }
            if !systemProxy.enabled { try systemProxy.enable(port: mixedPort) }
        } else {
            try systemProxy.restore(interactive: true)
        }
        lastError = nil
        return status
    }

    func proxies() async throws -> Any {
        guard let run = child, state == "connected" else { return ["proxies": [:]] }
        return try await api("GET", "/proxies", run: run)
    }

    func savedSelections(profileID: String) throws -> Any {
        guard storage.activeProfile?.id == profileID,
              let stored = MacProxySelections(storage: storage, profileID: profileID) else {
            throw MacError("配置或连接状态已更改。")
        }
        return ["selections": stored.read()]
    }

    func selectProxy(group: String, name: String, profileID: String?) async throws -> Any {
        if let profileID {
            // The probe-only core validates membership before a selection is
            // persisted. It never takes over routes or opens a mixed port.
            return try await withProbe(profileID) { run in
                let result = try await self.api("PUT", "/proxies/\(self.pathSegment(group))", run: run, body: ["name": name])
                guard self.probes?.run === run, self.storage.activeProfile == self.probes?.profile,
                      let selection = run.selection else { throw MacError("配置或连接状态已更改。") }
                try selection.save(group: group, name: name)
                return result
            }
        }
        let run = try connected()
        let result = try await api("PUT", "/proxies/\(pathSegment(group))", run: run, body: ["name": name])
        guard child === run, state == "connected" else { throw MacError("代理已断开。") }
        try run.selection?.save(group: group, name: name)
        run.routeWarning = nil
        return result
    }

    func setFailoverGroup(_ group: String) async throws -> Any {
        let run = try connected()
        guard group.utf8.count <= 1024, !group.utf8.contains(0) else {
            throw MacError("该策略组不支持故障切换，请重新选择。")
        }
        let result = try await api("PUT", "/failover", run: run, body: ["group": group])
        guard child === run, state == "connected" else { throw MacError("代理已断开。") }
        return result
    }

    func testProxy(name: String, profileID: String?) async throws -> Any {
        let path = "/proxies/\(try pathSegment(name))/delay"
        guard let profileID else { return try await measure(path, run: connected()) }
        return try await withProbe(profileID) { run in try await self.measure(path, run: run) }
    }

    private func withProbe(_ profileID: String, operation: (CoreProcess) async throws -> Any) async throws -> Any {
        // Offline requests must never cross over into a newly started connection.
        guard child == nil, state != "disconnecting", let profile = storage.activeProfile,
              profile.id == profileID else { throw MacError("配置或连接状态已更改。") }
        let session: ProbeSession
        if let current = probes, current.profile == profile {
            session = current
        } else {
            if let old = takeProbes() { Task { await old.stop() } }
            session = try ProbeSession(profile, storage: storage)
            probes = session
        }
        session.idle?.cancel()
        session.pending += 1
        defer {
            session.pending -= 1
            if session.pending == 0, session === probes {
                session.idle = Task { [weak self, weak session] in
                    // Leave time for the queue to refill a freed slot.
                    try? await Task.sleep(for: .seconds(2))
                    guard !Task.isCancelled, let self, let session, session === self.probes else { return }
                    session.idle = nil
                    await self.takeProbes()?.stop()
                }
            }
        }
        try await session.ready.value
        guard session === probes, profile == storage.activeProfile, session.run.process.isRunning else {
            throw MacError("配置或连接状态已更改。")
        }
        let result = try await operation(session.run)
        guard session === probes, profile == storage.activeProfile else { throw MacError("配置或连接状态已更改。") }
        return result
    }

    private func takeProbes() -> CoreProcess? {
        let current = probes
        probes = nil
        current?.idle?.cancel()
        return current?.run
    }

    private func measure(_ path: String, run: CoreProcess) async throws -> Any {
        try await api("GET", path, run: run, query: [
            URLQueryItem(name: "url", value: "https://www.gstatic.com/generate_204"),
            URLQueryItem(name: "timeout", value: "5000"),
        ], session: latencyController)
    }

    // The core writes its sanitized, platform-adjusted input atomically before
    // signalling readiness. Never read a stopped session or the offline probe.
    func runtimeProfile() async throws -> [String: Any] {
        let run = try connected()
        let file = storage.coreDirectory.appendingPathComponent("config.yaml")
        let currentMode = mode.rawValue
        let text = try await Task.detached(priority: .userInitiated) {
            guard let bytes = try? Data(contentsOf: file, options: .mappedIfSafe),
                  bytes.count <= 16 * 1024 * 1024, var source = String(data: bytes, encoding: .utf8),
                  let line = source.range(of: #"(?m)^mode: (rule|global|direct)$"#, options: .regularExpression)
            else { throw MacError("无法读取当前运行配置。") }
            source.replaceSubrange(line, with: "mode: " + currentMode)
            return source
        }.value
        guard run === child, state == "connected", run.process.isRunning, mode.rawValue == currentMode,
              let startedAt else { throw MacError("配置或连接状态已更改。") }
        return ["yaml":text, "startedAt":startedAt, "mode":currentMode, "tun":run.tun,
                "systemProxy":systemProxy.enabled, "port":mixedPort]
    }

    func connections() async throws -> Any {
        guard let run = child, state == "connected" else {
            return ["connections": [], "uploadTotal": 0, "downloadTotal": 0] as [String: Any]
        }
        return try await api("GET", "/connections", run: run)
    }

    func closeConnection(id: String?) async throws -> Any {
        let path = try id.map { "/connections/\(try pathSegment($0))" } ?? "/connections"
        return try await api("DELETE", path, run: connected())
    }

    func sessionLimits(_ query: [String: Any]) async throws -> Any {
        let run = try connected()
        let result = try await api("POST", "/session-limits", run: run, body: query)
        guard child === run, state == "connected" else { throw MacError("连接已改变。") }
        if query["operation"] as? String != "read" {
            limitWatcher?.cancel()
            limitWatcher = nil
            if let plan = result as? [String: Any], plan["active"] as? Bool == true {
                // This task belongs to the native process, independent of
                // WebKit throttling, visibility or the current page.
                limitWatcher = Task { [weak self, weak run] in
                    while !Task.isCancelled {
                        do { try await Task.sleep(nanoseconds: 1_000_000_000) } catch { return }
                        guard let self, let run, self.child === run, self.state == "connected" else { return }
                        guard let live = try? await self.api("POST", "/session-limits", run: run,
                                                           body: ["operation": "read"]) as? [String: Any] else { continue }
                        guard !Task.isCancelled, self.child === run, self.state == "connected" else { return }
                        guard live["active"] as? Bool == true else { return }
                        guard let due = live["due"] as? String, due == "time" || due == "volume" else { continue }
                        self.limitWatcher = nil
                        do {
                            _ = try await self.stop(interactive: false)
                            if self.child == nil { self.stoppedBy = due }
                        } catch {
                            // Keep the proxy alive if restoring the previous
                            // macOS proxy settings needs user authorization.
                            _ = try? await self.api("POST", "/session-limits", run: run,
                                body: ["operation": "cancel", "session": live["session"] as? String ?? ""])
                            self.lastError = "无法自动恢复系统代理，请手动断开并确认系统授权。"
                        }
                        return
                    }
                }
            }
        }
        return result
    }

    func trafficWindow(_ query: [String: Any]) async throws -> Any {
        try await api("POST", "/traffic-window", run: connected(), body: query)
    }

    func inspectRules(_ query: [String: Any]) async throws -> Any {
        try await api("POST", "/inspect-rules", run: connected(), body: query)
    }

    func sharing(_ args: [String: Any]) async throws -> Any {
        try await api("POST", "/sharing", run: connected(), body: args)
    }

    func rules() async throws -> Any {
        guard let run = child, state == "connected" else { return ["rules": []] }
        return try await api("GET", "/rules", run: run)
    }

    func logs() -> [[String: Any]] { entries }

    private func receive(_ events: [CoreEvent], from run: CoreProcess) {
        for event in events {
            switch event.kind {
            case "ready":
                run.controllerPort = event.port
                run.routeWarning = event.message
                run.tun = event.tun == true
                if let version = event.version { coreVersion = "Mihomo \(version)" }
            case "error":
                run.failure = event.message
            case "failover":
                run.routeWarning = nil
                fallthrough
            case "log":
                if let message = event.message?.prefix(2048) {
                    entries.append(["message": String(message), "level": event.level ?? "info",
                                    "time": event.time ?? Date().timeIntervalSince1970 * 1000])
                }
            default:
                break
            }
        }
        if entries.count > 400 { entries.removeFirst(entries.count - 400) }
    }

    private func unexpectedExit(_ run: CoreProcess) {
        limitWatcher?.cancel()
        limitWatcher = nil
        child = nil
        state = "error"
        startedAt = nil
        lastError = run.failure ?? "代理内核意外退出。"
        do {
            try systemProxy.restore(interactive: false)
        } catch {
            lastError = "代理内核已退出。请关闭系统代理以恢复之前的网络设置。"
        }
    }

    private func connected() throws -> CoreProcess {
        guard let run = child, state == "connected", run.process.isRunning else {
            throw MacError("代理尚未启动。")
        }
        return run
    }

    private func pathSegment(_ value: String) throws -> String {
        let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~")
        guard !value.isEmpty, value != ".", value != "..", value.utf8.count <= 1024,
              let escaped = value.addingPercentEncoding(withAllowedCharacters: allowed) else {
            throw MacError("无效的代理名称或连接编号。")
        }
        return escaped
    }

    private func api(_ method: String, _ path: String, run: CoreProcess, body: [String: Any]? = nil,
                     query: [URLQueryItem]? = nil, session: URLSession? = nil) async throws -> Any {
        guard let port = run.controllerPort, (1...65535).contains(port) else {
            throw MacError("无法连接代理控制器。")
        }
        var address = URLComponents()
        address.scheme = "http"
        address.host = "127.0.0.1"
        address.port = port
        address.percentEncodedPath = path
        address.queryItems = query
        guard let url = address.url else { throw MacError("无效的代理控制请求。") }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData)
        request.httpMethod = method
        request.setValue("Bearer \(run.secret)", forHTTPHeaderField: "Authorization")
        if let body {
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let (data, response) = try await (session ?? controller).data(for: request)
        guard let response = response as? HTTPURLResponse else { throw MacError("代理控制器响应无效。") }
        guard (200..<300).contains(response.statusCode) else {
            let error = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
            throw MacError(error?["message"] as? String ?? "代理控制请求失败（HTTP \(response.statusCode)）。")
        }
        if data.isEmpty { return NSNull() }
        return try JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed])
    }
}

private final class ControllerRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

private struct CoreEvent: Decodable {
    var kind: String
    var message: String?
    var port: Int?
    var version: String?
    var tun: Bool?
    var level: String?
    var time: Double?
}

@MainActor
private final class ProbeSession {
    let profile: PrivateStorage.ActiveProfile
    let run = CoreProcess()
    let ready: Task<Void, Error>
    var pending = 0
    var idle: Task<Void, Never>?

    init(_ profile: PrivateStorage.ActiveProfile, storage: PrivateStorage) throws {
        self.profile = profile
        let data = Data(profile.config.utf8)
        _ = try profileText(data)
        run.selection = MacProxySelections(storage: storage, profileID: profile.id)
        try run.launch(binary: coreBinary(), config: data, arguments: ["-probe-only"], receive: { [weak run] events in
            for event in events {
                if event.kind == "ready" { run?.controllerPort = event.port }
                if event.kind == "error" { run?.failure = event.message }
            }
        }, exit: {})
        ready = Task { [run] in try await run.waitUntilReady() }
    }
}

@MainActor
private final class CoreProcess {
    let process = Process()
    let secret = UUID().uuidString + UUID().uuidString
    var controllerPort: Int?
    var selection: MacProxySelections?
    var failoverGroup: String?
    var routeWarning: String?
    var failure: String?
    var tun = false
    private var requestsTun = false

    func launch(binary: URL, home: URL, config: Data, port: Int, tun: Bool, mode: RoutingMode,
                receive: @escaping @MainActor ([CoreEvent]) -> Void, exit: @escaping @MainActor () -> Void) throws {
        var arguments = ["-home", home.path, "-port", String(port), "-mode", mode.rawValue]
        if tun {
            requestsTun = true
            arguments.append("-tun")
        }
        try launch(binary: binary, config: config, arguments: arguments, receive: receive, exit: exit)
    }

    func launch(binary: URL, config: Data, arguments: [String],
                receive: @escaping @MainActor ([CoreEvent]) -> Void, exit: @escaping @MainActor () -> Void) throws {
        process.executableURL = binary
        var arguments = arguments + ["-parent", String(getpid())]
        if !requestsTun && MacTunService.otherFakeIPTunnel { arguments.append("-external-fake-ip") }
        if let directory = Bundle.main.resourceURL?.appendingPathComponent("Geo", isDirectory: true),
           FileManager.default.fileExists(atPath: directory.path) {
            arguments += ["-geo-assets", directory.path]
        }
        process.arguments = arguments
        var environment = ProcessInfo.processInfo.environment
        environment.removeValue(forKey: "SKIP_SAFE_PATH_CHECK")
        environment.removeValue(forKey: "SAFE_PATHS")
        environment["LGCLASH_CONTROLLER_SECRET"] = secret
        environment["LGCLASH_SELECTION_FILE"] = selection?.file.path
        environment["LGCLASH_FAILOVER_GROUP"] = failoverGroup
        process.environment = environment

        let input = Pipe()
        let output = Pipe()
        process.standardInput = input
        process.standardOutput = output
        process.standardError = output
        let reader = CoreEventReader()
        output.fileHandleForReading.readabilityHandler = { handle in
            let chunk = handle.availableData
            if chunk.isEmpty {
                handle.readabilityHandler = nil
            } else {
                let events = reader.read(chunk)
                if !events.isEmpty { DispatchQueue.main.async { receive(events) } }
            }
        }
        process.terminationHandler = { _ in DispatchQueue.main.async { exit() } }
        do {
            try process.run()
        } catch {
            output.fileHandleForReading.readabilityHandler = nil
            throw error
        }
        let sink = input.fileHandleForWriting
        DispatchQueue.global(qos: .userInitiated).async {
            defer { try? sink.close() }
            try? sink.write(contentsOf: config)
        }
    }

    func waitUntilReady() async throws {
        let deadline = ContinuousClock.now.advanced(by: .seconds(45))
        while controllerPort == nil && failure == nil && ContinuousClock.now < deadline {
            try await Task.sleep(for: .milliseconds(80))
            if !process.isRunning {
                // The last output chunk may be delivered just after termination.
                try await Task.sleep(for: .milliseconds(140))
                break
            }
        }
        if let failure { throw MacError(failure) }
        guard controllerPort != nil, process.isRunning else {
            throw MacError(process.isRunning ? "代理内核启动超时。" : "代理内核在启动时退出。")
        }
    }

    func stop() async {
        guard process.isRunning else { return }
        process.terminate()
        // The TUN service must finish restoring routes and DNS
        // before a restart can bring up another interface.
        for _ in 0..<(requestsTun ? 200 : 20) {
            if !process.isRunning { return }
            try? await Task.sleep(for: .milliseconds(80))
        }
        if process.isRunning { kill(process.processIdentifier, SIGKILL) }
    }
}

private final class CoreEventReader: @unchecked Sendable {
    private var pending = Data()

    func read(_ chunk: Data) -> [CoreEvent] {
        pending.append(chunk)
        var parsed: [CoreEvent] = []
        while let end = pending.firstIndex(of: 10) {
            let line = pending[..<end]
            if line.first == 123, let event = try? JSONDecoder().decode(CoreEvent.self, from: line) {
                parsed.append(event)
            }
            pending.removeSubrange(...end)
        }
        if pending.count > 256 * 1024 { pending.removeAll() }
        return parsed
    }
}
