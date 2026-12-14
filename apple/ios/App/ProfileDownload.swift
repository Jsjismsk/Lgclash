import Foundation

final class ProfileDownload: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    private let redirectLock = NSLock()
    private var redirectCount = 0
    private var redirectedQuota: String?

    static func fetch(_ address: String, ageSecretKey: String = "") async throws -> [String: Any] {
        guard let url = URL(string: address.trimmingCharacters(in: .whitespacesAndNewlines)),
              let target = Self.requestTarget(url) else {
            throw BridgeError("请输入有效的 HTTPS 订阅地址")
        }
        // Some panels only return Clash subscriptions to a recognized client.
        let deadline = ContinuousClock.now + .seconds(30)
        var failure = "订阅未返回有效的 Clash 配置或代理节点"
        for agent in ["mihomo/1.19.35", "Clash.Meta", "Clash"] {
            let remaining = ContinuousClock.now.duration(to: deadline)
            guard remaining > .zero else { throw BridgeError("下载订阅超时") }
            do {
                return try await ProfileDownload().read(target.url, authorization: target.authorization, agent: agent,
                                                        deadline: deadline, ageSecretKey: ageSecretKey)
            } catch let error as RetryableDownloadError {
                failure = error.message
            } catch let error as BridgeError {
                throw error
            } catch {
                throw BridgeError("无法下载订阅，请检查网络或订阅地址")
            }
        }
        throw BridgeError(failure)
    }

    private func read(_ url: URL, authorization: String?, agent: String, deadline: ContinuousClock.Instant,
                      ageSecretKey: String) async throws -> [String: Any] {
        let remaining = ContinuousClock.now.duration(to: deadline).components
        let time = max(0.1, Double(remaining.seconds) + Double(remaining.attoseconds) / 1e18)
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = min(12, time)
        configuration.timeoutIntervalForResource = time
        configuration.httpShouldSetCookies = false
        configuration.urlCredentialStorage = nil
        let session = URLSession(configuration: configuration, delegate: self, delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        var request = URLRequest(url: url)
        request.setValue(agent, forHTTPHeaderField: "User-Agent")
        request.setValue(authorization, forHTTPHeaderField: "Authorization")
        request.setValue("application/yaml, text/yaml, text/plain, application/json, */*", forHTTPHeaderField: "Accept")

        let (bytes, response) = try await session.bytes(for: request)
        guard let response = response as? HTTPURLResponse else { throw BridgeError("无法读取订阅响应") }
        if !(200...299).contains(response.statusCode) {
            let message = "订阅服务器返回 HTTP \(response.statusCode)"
            if [400, 403, 404, 406, 415, 422].contains(response.statusCode) {
                throw RetryableDownloadError(message: message)
            }
            throw BridgeError(message)
        }
        guard response.expectedContentLength <= Int64(TunnelFiles.configurationLimit) else {
            throw BridgeError("订阅文件超过 4 MB")
        }
        var data = Data()
        for try await byte in bytes {
            guard data.count < TunnelFiles.configurationLimit else { throw BridgeError("订阅文件超过 4 MB") }
            guard ContinuousClock.now < deadline else { throw BridgeError("下载订阅超时") }
            data.append(byte)
        }
        let content: String
        do {
            content = try await ProfileImport.shared.normalize(data, ageSecretKey: ageSecretKey)
        } catch let error as BridgeError {
            // A reported key error also permits servers which send an unencrypted format to a later agent.
            throw RetryableDownloadError(message: error.message)
        }
        let profileTitle = response.value(forHTTPHeaderField: "profile-title")
        let filename = response.value(forHTTPHeaderField: "content-disposition") == nil
            ? nil : response.suggestedFilename
        var result: [String: Any] = ["name": Self.name(profileTitle, fallback: filename ?? url.host), "content": content]
        if let userInfo = Self.quota(response) ?? redirectedQuotaSnapshot() {
            result["userInfo"] = userInfo
        }
        if let interval = response.value(forHTTPHeaderField: "profile-update-interval"),
           let hours = Int(interval), hours > 0 {
            result["refreshIntervalHours"] = hours
        }
        if let website = response.value(forHTTPHeaderField: "profile-web-page-url"),
           let url = URL(string: website), Self.permits(url) {
            result["website"] = url.absoluteString
        }
        return result
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        redirectLock.lock()
        redirectCount += 1
        redirectedQuota = Self.quota(response) ?? redirectedQuota
        let permitsRedirect = redirectCount <= 8
        redirectLock.unlock()
        guard permitsRedirect, let destination = request.url, Self.permits(destination) else {
            completionHandler(nil)
            return
        }

        var redirected = request
        if let previous = response.url, let original = task.originalRequest,
           Self.sameOrigin(previous, destination), original.url.map({ Self.sameOrigin($0, destination) }) == true {
            redirected.setValue(original.value(forHTTPHeaderField: "Authorization"), forHTTPHeaderField: "Authorization")
        } else {
            redirected.setValue(nil, forHTTPHeaderField: "Authorization")
        }
        completionHandler(redirected)
    }

    private func redirectedQuotaSnapshot() -> String? {
        redirectLock.lock()
        defer { redirectLock.unlock() }
        return redirectedQuota
    }

    private static func quota(_ response: HTTPURLResponse) -> String? {
        response.value(forHTTPHeaderField: "subscription-userinfo")
            ?? response.value(forHTTPHeaderField: "x-amz-meta-subscription-userinfo")
    }

    private static func permits(_ url: URL) -> Bool {
        url.scheme?.lowercased() == "https" && url.host?.isEmpty == false && url.user == nil && url.password == nil
    }

    private static func sameOrigin(_ source: URL, _ destination: URL) -> Bool {
        source.scheme?.lowercased() == destination.scheme?.lowercased() &&
        source.host?.lowercased() == destination.host?.lowercased() &&
        (source.port ?? 443) == (destination.port ?? 443)
    }

    private static func requestTarget(_ url: URL) -> (url: URL, authorization: String?)? {
        guard var components = URLComponents(url: url, resolvingAgainstBaseURL: false),
              components.scheme?.lowercased() == "https",
              components.host?.isEmpty == false,
              components.port.map({ (1...65535).contains($0) }) != false else { return nil }
        let authorization = components.user.map {
            "Basic " + Data("\($0):\(components.password ?? "")".utf8).base64EncodedString()
        }
        components.user = nil
        components.password = nil
        components.fragment = nil
        guard let url = components.url else { return nil }
        return (url, authorization)
    }

    private static func name(_ value: String?, fallback: String?) -> String {
        var display = value ?? fallback ?? "订阅"
        if display.lowercased().hasPrefix("base64:") {
            let token = String(display.dropFirst(7)).trimmingCharacters(in: .whitespacesAndNewlines)
                .replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
            let encoded = token + String(repeating: "=", count: (4 - token.count % 4) % 4)
            display = Data(base64Encoded: encoded).flatMap { String(data: $0, encoding: .utf8) } ?? (fallback ?? "订阅")
        }
        let name = display.trimmingCharacters(in: .whitespacesAndNewlines)
        return name.isEmpty ? fallback ?? "订阅" : String(name.prefix(120))
    }
}

private struct RetryableDownloadError: Error {
    let message: String
}
