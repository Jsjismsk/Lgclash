import Foundation

let maxProfileBytes = 4 * 1024 * 1024

struct MacError: LocalizedError {
    let message: String

    init(_ message: String) {
        self.message = message
    }

    var errorDescription: String? { message }
}

@MainActor
final class PrivateStorage {
    let directory: URL
    private var profileIDs: Set<UUID>?
    private(set) var activeProfile: ActiveProfile?

    // Read once per committed workspace change, not once per node. Match
    // effectiveContent() so probes see the same overrides as a connection.
    struct ActiveProfile: Equatable {
        let id: String
        let config: String

        init?(_ value: Any) {
            guard let data = value as? [String: Any], let id = data["activeId"] as? String,
                  let profiles = data["profiles"] as? [[String: Any]],
                  let profile = profiles.first(where: { $0["id"] as? String == id }),
                  let content = profile["content"] as? String else { return nil }
            self.id = id
            let overrides = profile["overrides"] as? [String: Any]
            config = overrides?["enabled"] as? Bool == true ? profile["effectiveConfig"] as? String ?? content : content
        }
    }

    convenience init() throws {
        let support = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                                  appropriateFor: nil, create: true)
        try self.init(directory: support.appendingPathComponent("Lgclash Apple", isDirectory: true))
    }

    init(directory: URL) throws {
        self.directory = directory
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true,
                                                attributes: [.posixPermissions: 0o700])
        try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: directory.path)
    }

    var coreDirectory: URL { directory.appendingPathComponent("mihomo", isDirectory: true) }
    var proxySnapshot: URL { directory.appendingPathComponent("system-proxy.plist") }
    private var state: URL { directory.appendingPathComponent("state.json") }

    private var settings: URL { directory.appendingPathComponent("preferences.json") }
    private var workspaceRevision: String?
    private var writing = false

    func load() throws -> Any {
        guard FileManager.default.fileExists(atPath: state.path) else {
            activeProfile = nil
            workspaceRevision = nil
            profileIDs = nil
            return NSNull()
        }
        guard var saved = try JSONSerialization.jsonObject(with: Data(contentsOf: state)) as? [String: Any] else {
            throw MacError("应用数据格式有误。")
        }
        workspaceRevision = saved.removeValue(forKey: "_workspaceRevision") as? String
        // A crash just after a new workspace is committed may leave the
        // previous settings file on disk. Never apply it to another revision.
        if let revision = workspaceRevision,
           let bytes = try? Data(contentsOf: settings),
           let changes = try? JSONSerialization.jsonObject(with: bytes) as? [String: Any],
           changes["revision"] as? String == revision,
           let preferences = changes["preferences"] as? [String: Any] {
            saved["preferences"] = preferences
        }
        profileIDs = Self.ids(in: saved)
        activeProfile = ActiveProfile(saved)
        return saved
    }

    // Each complete save includes a preferences checkpoint. Small edits between
    // checkpoints should take constant time regardless of subscription size.
    func savePreferences(_ preferences: [String: Any]) async throws {
        guard !writing else { throw MacError("正在保存，请稍后重试。") }
        writing = true
        defer { writing = false }
        let file = state, overlay = settings
        if let revision = workspaceRevision {
            try await Task.detached(priority: .userInitiated) {
                try Self.write(["revision": revision, "preferences": preferences], to: overlay)
            }.value
            return
        }
        // First save on a new install or after upgrading a legacy state file.
        workspaceRevision = try await Task.detached(priority: .userInitiated) {
            var workspace: [String: Any] = ["profiles": [], "activeId": NSNull()]
            if FileManager.default.fileExists(atPath: file.path) {
                guard let saved = try JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any],
                      saved["profiles"] is [[String: Any]] else { throw MacError("应用数据格式有误。") }
                workspace = saved
            }
            workspace["preferences"] = preferences
            return try Self.checkpoint(workspace, state: file, settings: overlay)
        }.value
    }

    func saveWorkspace(_ value: Any) async throws {
        guard !writing else { throw MacError("正在保存，请稍后重试。") }
        writing = true
        defer { writing = false }
        let file = state, overlay = settings
        workspaceRevision = try await Task.detached(priority: .userInitiated) {
            try Self.checkpoint(value, state: file, settings: overlay)
        }.value
        committed(value)
    }

    // Also used by command-line tests without the WebView event loop.
    func save(_ value: Any) throws {
        guard !writing else { throw MacError("正在保存，请稍后重试。") }
        workspaceRevision = try Self.checkpoint(value, state: state, settings: settings)
        committed(value)
    }

    nonisolated private static func checkpoint(_ value: Any, state: URL, settings: URL) throws -> String {
        guard var data = value as? [String: Any] else { throw MacError("应用数据格式有误。") }
        let revision = UUID().uuidString
        data["_workspaceRevision"] = revision
        try write(data, to: state)
        try? FileManager.default.removeItem(at: settings)
        return revision
    }

    nonisolated private static func write(_ value: Any, to file: URL) throws {
        guard value is [String: Any], JSONSerialization.isValidJSONObject(value) else {
            throw MacError("应用数据格式有误。")
        }
        let data = try JSONSerialization.data(withJSONObject: value)
        try data.write(to: file, options: .atomic)
    }

    private func committed(_ value: Any) {
        activeProfile = ActiveProfile(value)
        // Delete only records belonging to profiles removed by this committed
        // save. Never infer a removal from malformed data or a missing file.
        let retained = Self.ids(in: value)
        if let profileIDs, let retained {
            for removed in profileIDs.subtracting(retained) {
                MacProxySelections(storage: self, profileID: removed.uuidString)?.remove()
            }
        }
        profileIDs = retained
    }

    private static func ids(in value: Any) -> Set<UUID>? {
        guard let profiles = (value as? [String: Any])?["profiles"] as? [[String: Any]] else { return nil }
        let ids = profiles.compactMap { ($0["id"] as? String).flatMap(UUID.init(uuidString:)) }
        return ids.count == profiles.count ? Set(ids) : nil
    }
}

private struct SubscriptionTarget {
    let url: URL
    let authorization: String?

    init?(_ text: String) {
        guard var components = URLComponents(string: text), components.scheme?.lowercased() == "https",
              let host = components.host, !host.isEmpty,
              components.port.map({ (1...65535).contains($0) }) ?? true else { return nil }
        if components.user != nil || components.password != nil {
            let credentials = (components.user ?? "") + ":" + (components.password ?? "")
            authorization = "Basic " + Data(credentials.utf8).base64EncodedString()
        } else {
            authorization = nil
        }
        components.user = nil
        components.password = nil
        components.fragment = nil
        guard let url = components.url else { return nil }
        self.url = url
    }
}

private struct SecureOrigin: Equatable {
    let host: String
    let port: Int

    init?(_ url: URL?) {
        guard let url, url.scheme?.lowercased() == "https", let host = url.host?.lowercased() else { return nil }
        self.host = host
        self.port = url.port ?? 443
    }
}

private final class SubscriptionRedirect: NSObject, URLSessionTaskDelegate {
    private let lock = NSLock()
    private var redirects = 0
    private var userInfo: String?
    private var authorization: String?

    init(authorization: String?) {
        self.authorization = authorization
    }

    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        let forwarded: URLRequest? = lock.withLock {
            redirects += 1
            userInfo = Self.quota(from: response) ?? userInfo
            guard redirects < 8, let url = request.url,
                  url.user == nil, url.password == nil,
                  let origin = SecureOrigin(url) else { return nil }
            if origin != SecureOrigin(response.url) {
                authorization = nil
            }
            var forwarded = request
            forwarded.setValue(authorization, forHTTPHeaderField: "Authorization")
            forwarded.setValue(nil, forHTTPHeaderField: "Referer")
            forwarded.setValue(subscriptionUserAgent, forHTTPHeaderField: "User-Agent")
            return forwarded
        }
        if forwarded == nil { task.cancel() }
        completionHandler(forwarded)
    }

    func quota(from response: HTTPURLResponse) -> String? {
        lock.withLock { Self.quota(from: response) ?? userInfo }
    }

    private static func quota(from response: HTTPURLResponse) -> String? {
        response.value(forHTTPHeaderField: "Subscription-Userinfo")
            ?? response.value(forHTTPHeaderField: "X-Amz-Meta-Subscription-Userinfo")
    }
}

private func subscriptionName(_ response: HTTPURLResponse, url: URL) -> String {
    let suggested = response.value(forHTTPHeaderField: "Content-Disposition") == nil ? nil : response.suggestedFilename
    let fallback = (suggested == nil || suggested == "Unknown" ? url.host : suggested) ?? "订阅"
    guard var title = response.value(forHTTPHeaderField: "Profile-Title") else { return fallback }
    title = title.trimmingCharacters(in: .whitespacesAndNewlines)
    if title.lowercased().hasPrefix("base64:") {
        var token = title.dropFirst(7).trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        token += String(repeating: "=", count: (4 - token.count % 4) % 4)
        guard let data = Data(base64Encoded: token), let name = String(data: data, encoding: .utf8) else { return fallback }
        title = name.trimmingCharacters(in: .whitespacesAndNewlines)
    }
    guard !title.isEmpty, title.rangeOfCharacter(from: .controlCharacters) == nil else { return fallback }
    return String(title.prefix(96))
}

private let subscriptionUserAgent = "mihomo/1.19.35"
private let subscriptionTimeout: TimeInterval = 20

// Select a route for this download only. Neither global proxy settings nor a
// suspended old listener should decide where a subscription URL is sent.
func subscriptionConfiguration(mixedPort: Int?) throws -> URLSessionConfiguration {
    let settings = URLSessionConfiguration.ephemeral
    var proxy: [String: Any] = [
        "HTTPEnable": 0, "HTTPSEnable": 0, "SOCKSEnable": 0,
        "ProxyAutoConfigEnable": 0, "ProxyAutoDiscoveryEnable": 0,
    ]
    if let port = mixedPort {
        guard (1024...65535).contains(port) else { throw MacError("代理端口必须在 1024 至 65535 之间。") }
        proxy["HTTPSEnable"] = 1
        proxy["HTTPSProxy"] = "127.0.0.1"
        proxy["HTTPSPort"] = port
        proxy["ExceptionsList"] = ["localhost", "127.0.0.1", "::1"]
    }
    settings.connectionProxyDictionary = proxy
    settings.timeoutIntervalForResource = subscriptionTimeout
    settings.timeoutIntervalForRequest = subscriptionTimeout
    settings.urlCredentialStorage = nil
    return settings
}

func downloadSubscription(_ address: String, ageSecretKey: String? = nil, mixedPort: Int? = nil,
                          protocolClasses: [AnyClass]? = nil) async throws -> [String: Any] {
    guard let target = SubscriptionTarget(address) else { throw MacError("请输入有效的 HTTPS 订阅地址。") }
    let settings = try subscriptionConfiguration(mixedPort: mixedPort)
    if let protocolClasses { settings.protocolClasses = protocolClasses }
    let redirect = SubscriptionRedirect(authorization: target.authorization)
    let session = URLSession(configuration: settings, delegate: redirect, delegateQueue: nil)
    defer { session.invalidateAndCancel() }

    var request = URLRequest(url: target.url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: subscriptionTimeout)
    request.setValue(subscriptionUserAgent, forHTTPHeaderField: "User-Agent")
    request.setValue(target.authorization, forHTTPHeaderField: "Authorization")
    request.setValue("application/yaml, text/yaml, text/plain, application/json, */*", forHTTPHeaderField: "Accept")
    var data = Data()
    let http: HTTPURLResponse
    do {
        let (bytes, response) = try await session.bytes(for: request)
        guard let result = response as? HTTPURLResponse else {
            throw MacError("订阅服务器返回了无效的响应。")
        }
        http = result
        // A partial response may already contain a syntactically valid YAML
        // list, but must never replace the user's working subscription.
        guard (200..<300).contains(http.statusCode), http.statusCode != 206 else {
            throw MacError("订阅服务器返回 HTTP \(http.statusCode)。")
        }
        guard http.expectedContentLength <= maxProfileBytes else { throw MacError("订阅大小超过 4 MiB。") }
        for try await byte in bytes {
            guard data.count < maxProfileBytes else { throw MacError("订阅大小超过 4 MiB。") }
            data.append(byte)
        }
    } catch let error as MacError {
        throw error
    } catch {
        try Task.checkCancellation()
        switch (error as? URLError)?.code {
        case .timedOut: throw MacError("下载订阅超时。")
        case .cancelled: throw MacError("订阅服务器返回了无效的响应。")
        default: throw MacError(data.isEmpty ? "下载订阅失败。请检查网络和订阅地址。" : "读取订阅失败。请检查网络和订阅地址。")
        }
    }
    try Task.checkCancellation()
    let content = try await normalizeSubscriptionData(data, ageSecretKey: ageSecretKey, response: http)
    try Task.checkCancellation()
    var profile: [String: Any] = ["name": subscriptionName(http, url: target.url), "content": content]
    profile["userInfo"] = redirect.quota(from: http)
    return profile
}

func profileText(_ data: Data) throws -> String {
    guard data.count <= maxProfileBytes else { throw MacError("配置大小超过 4 MiB。") }
    guard var value = String(data: data, encoding: .utf8) else { throw MacError("配置必须使用 UTF-8 编码。") }
    if value.first == "\u{feff}" { value.removeFirst() }
    guard !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { throw MacError("配置内容为空。") }
    return value
}

func coreBinary() throws -> URL {
    guard let executable = Bundle.main.executableURL else {
        throw MacError("无法打开 Lgclash 原生运行时。")
    }
    let directory = executable.deletingLastPathComponent()
    let helper = directory.appendingPathComponent("lgclash-core")
    guard FileManager.default.isExecutableFile(atPath: helper.path) else {
        throw MacError("无法找到内置的 Mihomo 内核。")
    }
    return helper
}

func normalizeSubscription(_ content: String, encoding: String?, ageSecretKey: String?) async throws -> [String: String] {
    let data: Data
    switch encoding {
    case nil:
        data = Data(content.utf8)
    case "base64":
        guard content.utf8.count <= 4 * ((maxProfileBytes + 2) / 3),
              let bytes = Data(base64Encoded: content) else {
            throw MacError("配置文件编码无效或超出 4 MiB。")
        }
        data = bytes
    default:
        throw MacError("不支持的配置文件编码。")
    }
    return ["content": try await normalizeSubscriptionData(data, ageSecretKey: ageSecretKey)]
}

func previewProfileOverrides(_ content: String, overrides: [String: Any]) async throws -> [String: String] {
    guard JSONSerialization.isValidJSONObject(overrides) else { throw MacError("配置覆写格式无效或超出大小限制。") }
    let settings = try JSONSerialization.data(withJSONObject: overrides)
    guard settings.count <= 128 * 1024 else { throw MacError("配置覆写格式无效或超出大小限制。") }
    let result = try await normalizeSubscriptionData(Data(content.utf8), ageSecretKey: nil, overrides: settings)
    return ["content": result]
}

private func normalizeSubscriptionData(_ data: Data, ageSecretKey: String?, overrides: Data? = nil,
                                       response: HTTPURLResponse? = nil) async throws -> String {
    guard data.count <= maxProfileBytes else { throw MacError("订阅大小超过 4 MiB。") }
    let binary = try coreBinary()
    let geo = Bundle.main.resourceURL?.appendingPathComponent("Geo", isDirectory: true)
    let payload = overrides.map { $0 + Data([0x0a]) + data } ?? data
    return try await Task.detached(priority: .userInitiated) {
        let task = Process()
        let input = Pipe()
        let output = Pipe()
        let failure = Pipe()
        task.executableURL = binary
        var arguments = [overrides == nil ? "--normalize-profile" : "--merge-profile"]
        if let geo, FileManager.default.fileExists(atPath: geo.path) {
            arguments += ["-geo-assets", geo.path]
        }
        if let response {
            arguments.append("--subscription")
            if let charset = response.textEncodingName, charset.utf8.count <= 64 {
                arguments.append("--charset=" + charset)
            }
        }
        task.arguments = arguments
        var environment = ProcessInfo.processInfo.environment
        environment.removeValue(forKey: "SKIP_SAFE_PATH_CHECK")
        environment.removeValue(forKey: "SAFE_PATHS")
        environment["LGCLASH_SUBSCRIPTION_AGE_KEY"] = ageSecretKey
        task.environment = environment
        task.standardInput = input
        task.standardOutput = output
        task.standardError = failure
        try task.run()
        let sink = input.fileHandleForWriting
        DispatchQueue.global(qos: .userInitiated).async {
            defer { try? sink.close() }
            try? sink.write(contentsOf: payload)
        }
        let result = try output.fileHandleForReading.readToEnd() ?? Data()
        let details = try failure.fileHandleForReading.readToEnd() ?? Data()
        task.waitUntilExit()
        guard task.terminationStatus == 0 else {
            let message = String(decoding: details.prefix(512), as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
            throw MacError(message.isEmpty ? "无法校验订阅配置。" : message)
        }
        return try profileText(result)
    }.value
}
