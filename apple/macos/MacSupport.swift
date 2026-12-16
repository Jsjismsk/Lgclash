import Darwin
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

    var coreDirectory: URL { directory.appendingPathComponent("mihomo", isDirectory: true) }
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

private final class IconRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

private func publicIconHost(_ host: String) -> Bool {
    var results: UnsafeMutablePointer<addrinfo>?
    guard getaddrinfo(host, nil, nil, &results) == 0, let first = results else { return false }
    defer { freeaddrinfo(first) }
    while let next = results {
        let address = next.pointee
        results = address.ai_next
        var buffer = [CChar](repeating: 0, count: Int(NI_MAXHOST))
        guard getnameinfo(address.ai_addr, address.ai_addrlen, &buffer, socklen_t(NI_MAXHOST),
                          nil, 0, NI_NUMERICHOST) == 0 else { return false }
        let numeric = String(cString: buffer)
        if address.ai_family == AF_INET6 {
            guard numeric.hasPrefix("2") || numeric.hasPrefix("3") else { return false } // 2000::/3
        } else {
            let bytes = numeric.split(separator: ".").compactMap { UInt8($0) }
            guard bytes.count == 4, ![0, 10, 127].contains(bytes[0]), bytes[0] < 224,
                  !(bytes[0] == 100 && (64...127).contains(bytes[1])),
                  !(bytes[0] == 169 && bytes[1] == 254),
                  !(bytes[0] == 172 && (16...31).contains(bytes[1])),
                  !(bytes[0] == 192 && bytes[1] == 168) else { return false }
        }
    }
    return true
}

// A policy icon is an untrusted, optional image. Do not send credentials,
// follow redirects, share subscription headers or reveal a signed URL in errors.
func downloadGroupIcon(_ address: String, mixedPort: Int?, protocolClasses: [AnyClass]? = nil) async throws -> [String: String] {
    let unavailable = MacError("无法加载策略组图标。")
    let limit = 256 * 1024
    guard address.utf8.count <= 2048, !address.contains("\\"), let url = URL(string: address),
          url.scheme?.lowercased() == "https", url.user == nil, url.password == nil,
          (url.port ?? 443) == 443, let host = url.host?.lowercased(),
          host.range(of: #"^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$"#, options: .regularExpression) != nil,
          host.range(of: #"(?:^|\.)(?:localhost|local|internal|lan|home|home\.arpa|onion)$"#, options: .regularExpression) == nil
    else { throw unavailable }
    // Avoid resolving a host outside the active Mihomo route. A direct
    // download also checks DNS answers for private and loopback addresses.
    if mixedPort == nil && protocolClasses == nil {
        let allowed = await Task.detached(priority: .utility) { publicIconHost(host) }.value
        guard allowed else { throw unavailable }
    }
    let settings = try subscriptionConfiguration(mixedPort: mixedPort)
    settings.httpShouldSetCookies = false
    settings.httpCookieStorage = nil
    settings.timeoutIntervalForResource = 8
    if let protocolClasses { settings.protocolClasses = protocolClasses }
    let session = URLSession(configuration: settings, delegate: IconRedirect(), delegateQueue: nil)
    defer { session.invalidateAndCancel() }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 8)
    request.setValue(subscriptionUserAgent, forHTTPHeaderField: "User-Agent")
    request.setValue("image/*", forHTTPHeaderField: "Accept")
    request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
    do {
        let (bytes, response) = try await session.bytes(for: request)
        guard let http = response as? HTTPURLResponse, http.statusCode == 200,
              http.expectedContentLength <= Int64(limit) else { throw unavailable }
        var data = Data()
        for try await byte in bytes {
            guard data.count < limit else { throw unavailable }
            data.append(byte)
        }
        guard !data.isEmpty else { throw unavailable }
        return ["data": data.base64EncodedString()]
    } catch { throw unavailable }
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
