import Foundation

let maxProfileBytes = 4 * 1024 * 1024

struct MacError: LocalizedError {
    let message: String

    init(_ message: String) {
        self.message = message
    }

    var errorDescription: String? { message }
}

struct PrivateStorage {
    let directory: URL

    init() throws {
        directory = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                                appropriateFor: nil, create: true)
            .appendingPathComponent("Lgclash Apple", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true,
                                                attributes: [.posixPermissions: 0o700])
        try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: directory.path)
    }

    var coreDirectory: URL { directory.appendingPathComponent("core", isDirectory: true) }
    var proxySnapshot: URL { directory.appendingPathComponent("system-proxy.plist") }
    private var state: URL { directory.appendingPathComponent("state.json") }

    func load() throws -> Any {
        guard FileManager.default.fileExists(atPath: state.path) else { return NSNull() }
        return try JSONSerialization.jsonObject(with: Data(contentsOf: state))
    }

    func save(_ value: Any) throws {
        guard value is [String: Any], JSONSerialization.isValidJSONObject(value) else {
            throw MacError("应用数据格式有误。")
        }
        let data = try JSONSerialization.data(withJSONObject: value, options: [.sortedKeys])
        try data.write(to: state, options: .atomic)
    }
}

final class SubscriptionRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(request.url.flatMap { subscriptionURL($0.absoluteString) } == nil ? nil : request)
    }
}

func subscriptionURL(_ text: String) -> URL? {
    guard let url = URL(string: text), url.scheme?.lowercased() == "https", url.host != nil,
          url.user == nil, url.password == nil else { return nil }
    return url
}

func downloadSubscription(_ address: String) async throws -> [String: Any] {
    guard let url = subscriptionURL(address) else { throw MacError("请输入有效的 HTTPS 订阅地址。") }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 25)
    request.setValue("Clash.Meta", forHTTPHeaderField: "User-Agent")
    let configuration = URLSessionConfiguration.ephemeral
    configuration.timeoutIntervalForResource = 35
    let session = URLSession(configuration: configuration, delegate: SubscriptionRedirect(), delegateQueue: nil)
    defer { session.invalidateAndCancel() }
    do {
        let (bytes, response) = try await session.bytes(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw MacError("订阅服务器返回 HTTP \((response as? HTTPURLResponse)?.statusCode ?? 0)。")
        }
        guard response.expectedContentLength <= maxProfileBytes else {
            throw MacError("订阅大小超过 4 MiB。")
        }
        var data = Data()
        for try await byte in bytes {
            guard data.count < maxProfileBytes else { throw MacError("订阅大小超过 4 MiB。") }
            data.append(byte)
        }
        let content = try profileText(data)
        let suggestedName = response.suggestedFilename
        let name = (suggestedName == nil || suggestedName == "Unknown" ? url.host : suggestedName) ?? "订阅"
        var profile: [String: Any] = ["name": name, "content": content]
        profile["userInfo"] = http.value(forHTTPHeaderField: "subscription-userinfo")
        return profile
    } catch let error as MacError {
        throw error
    } catch {
        throw MacError("下载订阅失败。请检查网络和订阅地址。")
    }
}

func profileText(_ data: Data) throws -> String {
    guard data.count <= maxProfileBytes else { throw MacError("配置大小超过 4 MiB。") }
    guard var value = String(data: data, encoding: .utf8) else { throw MacError("配置必须使用 UTF-8 编码。") }
    if value.first == "\u{feff}" { value.removeFirst() }
    guard !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { throw MacError("配置内容为空。") }
    return value
}

func coreBinary() throws -> URL {
    guard let binary = Bundle.main.executableURL?.deletingLastPathComponent()
        .appendingPathComponent("lgclash-core"), FileManager.default.isExecutableFile(atPath: binary.path) else {
        throw MacError("无法找到内置的 Mihomo 内核。")
    }
    return binary
}

func normalizeSubscription(_ content: String) async throws -> [String: String] {
    let data = Data(content.utf8)
    _ = try profileText(data)
    let binary = try coreBinary()
    return try await Task.detached(priority: .userInitiated) {
        let task = Process()
        let input = Pipe()
        let output = Pipe()
        task.executableURL = binary
        task.arguments = ["--normalize-profile"]
        task.standardInput = input
        task.standardOutput = output
        task.standardError = FileHandle.nullDevice
        try task.run()
        let sink = input.fileHandleForWriting
        DispatchQueue.global(qos: .userInitiated).async {
            defer { try? sink.close() }
            try? sink.write(contentsOf: data)
        }
        let result = try output.fileHandleForReading.readToEnd() ?? Data()
        task.waitUntilExit()
        guard task.terminationStatus == 0 else { throw MacError("无法识别订阅中的节点格式。") }
        return ["content": try profileText(result)]
    }.value
}
