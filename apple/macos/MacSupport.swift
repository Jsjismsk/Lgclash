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

    init() throws {
        directory = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                                appropriateFor: nil, create: true)
            .appendingPathComponent("Lgclash Apple", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true,
                                                attributes: [.posixPermissions: 0o700])
        try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: directory.path)
    }

    var coreDirectory: URL { directory.appendingPathComponent("concord", isDirectory: true) }
    var proxySnapshot: URL { directory.appendingPathComponent("system-proxy.plist") }
    private var state: URL { directory.appendingPathComponent("state.json") }

    func load() throws -> Any {
        guard FileManager.default.fileExists(atPath: state.path) else {
            activeProfile = nil
            return NSNull()
        }
        let saved = try JSONSerialization.jsonObject(with: Data(contentsOf: state))
        profileIDs = Self.ids(in: saved)
        activeProfile = ActiveProfile(saved)
        return saved
    }

    func save(_ value: Any) throws {
        guard value is [String: Any], JSONSerialization.isValidJSONObject(value) else {
            throw MacError("应用数据格式有误。")
        }
        let data = try JSONSerialization.data(withJSONObject: value, options: [.sortedKeys])
        try data.write(to: state, options: .atomic)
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

func downloadSubscription(_ address: String, ageSecretKey: String? = nil,
                          protocolClasses: [AnyClass]? = nil) async throws -> [String: Any] {
    guard let target = SubscriptionTarget(address) else { throw MacError("请输入有效的 HTTPS 订阅地址。") }
    let url = target.url
    let deadline = ContinuousClock.now.advanced(by: .seconds(30))
    var validationError: MacError?
    var responseError: MacError?
    for agent in ["mihomo/1.19.35", "Clash.Meta", "Clash"] {
        let remaining = ContinuousClock.now.duration(to: deadline)
        guard remaining > .zero else { break }
        let parts = remaining.components
        let timeout = min(12, Double(parts.seconds) + Double(parts.attoseconds) / 1e18)
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
        request.setValue(agent, forHTTPHeaderField: "User-Agent")
        request.setValue(target.authorization, forHTTPHeaderField: "Authorization")
        request.setValue("application/yaml, text/yaml, text/plain, application/json, */*", forHTTPHeaderField: "Accept")
        let settings = URLSessionConfiguration.ephemeral
        if let protocolClasses { settings.protocolClasses = protocolClasses }
        settings.timeoutIntervalForResource = timeout
        settings.urlCredentialStorage = nil
        let redirect = SubscriptionRedirect(authorization: target.authorization)
        let session = URLSession(configuration: settings, delegate: redirect, delegateQueue: nil)
        defer { session.invalidateAndCancel() }

        let result: (URLSession.AsyncBytes, URLResponse)
        do {
            result = try await session.bytes(for: request)
        } catch {
            try Task.checkCancellation()
            if (error as? URLError)?.code == .cancelled {
                throw MacError("订阅服务器返回了无效的响应。")
            }
            responseError = MacError("下载订阅失败。请检查网络和订阅地址。")
            continue
        }
        guard let http = result.1 as? HTTPURLResponse else {
            throw MacError("订阅服务器返回了无效的响应。")
        }
        let status = http.statusCode
        // A partial export can still contain syntactically valid YAML.
        guard (200..<300).contains(status), status != 206 else {
            let error = MacError("订阅服务器返回 HTTP \(status)。")
            guard [400, 403, 404, 406, 415, 422].contains(status) else { throw error }
            responseError = error
            continue
        }
        guard result.1.expectedContentLength <= maxProfileBytes else {
            throw MacError("订阅大小超过 4 MiB。")
        }
        var data = Data()
        do {
            for try await byte in result.0 {
                guard data.count < maxProfileBytes else { throw MacError("订阅大小超过 4 MiB。") }
                data.append(byte)
            }
        } catch let error as MacError {
            throw error
        } catch {
            try Task.checkCancellation()
            responseError = MacError("读取订阅失败。请检查网络和订阅地址。")
            continue
        }
        let content: String
        do {
            content = try await normalizeSubscriptionData(data, ageSecretKey: ageSecretKey, response: http)
        } catch let error as MacError {
            validationError = validationError ?? error
            continue
        }

        try Task.checkCancellation()
        var profile: [String: Any] = ["name": subscriptionName(http, url: url), "content": content]
        profile["userInfo"] = redirect.quota(from: http)
        return profile
    }
    throw validationError ?? responseError ?? MacError("下载订阅超时。")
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
    let core = directory.appendingPathComponent("concord")
    guard [helper, core].allSatisfy({ FileManager.default.isExecutableFile(atPath: $0.path) }) else {
        throw MacError("无法找到内置的 Concord 内核。")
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
    let payload = overrides.map { $0 + Data([0x0a]) + data } ?? data
    return try await Task.detached(priority: .userInitiated) {
        let task = Process()
        let input = Pipe()
        let output = Pipe()
        let failure = Pipe()
        task.executableURL = binary
        var arguments = [overrides == nil ? "--normalize-profile" : "--merge-profile"]
        if let response {
            arguments.append("--subscription")
            if let charset = response.textEncodingName, charset.utf8.count <= 64 {
                arguments.append("--charset=" + charset)
            }
        }
        task.arguments = arguments
        var environment = ProcessInfo.processInfo.environment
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
