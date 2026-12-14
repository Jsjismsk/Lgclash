import Foundation

final class ProfileDownload: NSObject, URLSessionTaskDelegate {
    static func fetch(_ address: String) async throws -> [String: Any] {
        guard let url = URL(string: address), Self.permits(url) else {
            throw BridgeError("请输入有效的 HTTPS 订阅地址")
        }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 15
        configuration.timeoutIntervalForResource = 30
        configuration.httpShouldSetCookies = false
        let session = URLSession(configuration: configuration, delegate: ProfileDownload(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        var request = URLRequest(url: url)
        request.setValue("clash.meta/mihomo Lgclash/\(TunnelFiles.version)", forHTTPHeaderField: "User-Agent")
        do {
            let (bytes, response) = try await session.bytes(for: request)
            guard let response = response as? HTTPURLResponse else { throw BridgeError("无法读取订阅响应") }
            guard (200...299).contains(response.statusCode) else {
                throw BridgeError("订阅服务器返回 HTTP \(response.statusCode)")
            }
            guard response.expectedContentLength <= Int64(TunnelFiles.configurationLimit) else {
                throw BridgeError("订阅文件超过 4 MB")
            }
            var data = Data()
            for try await byte in bytes {
                guard data.count < TunnelFiles.configurationLimit else { throw BridgeError("订阅文件超过 4 MB") }
                data.append(byte)
            }
            guard let text = String(data: data, encoding: .utf8), !text.isEmpty else {
                throw BridgeError("订阅内容为空或不是 UTF-8 文本")
            }
            let profileTitle = response.value(forHTTPHeaderField: "profile-title")
            var result: [String: Any] = ["name": name(profileTitle, fallback: url.host), "content": text]
            if let userInfo = response.value(forHTTPHeaderField: "subscription-userinfo") {
                result["userInfo"] = userInfo
            }
            return result
        } catch let error as BridgeError {
            throw error
        } catch {
            throw BridgeError("无法下载订阅，请检查网络或订阅地址")
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(request.url.map(Self.permits) == true ? request : nil)
    }

    private static func permits(_ url: URL) -> Bool {
        url.scheme?.lowercased() == "https" && url.host?.isEmpty == false && url.user == nil && url.password == nil
    }

    private static func name(_ value: String?, fallback: String?) -> String {
        guard var value else { return fallback ?? "订阅" }
        if value.lowercased().hasPrefix("base64:") {
            let encoded = String(value.dropFirst(7)).trimmingCharacters(in: .whitespacesAndNewlines)
            value = Data(base64Encoded: encoded).flatMap { String(data: $0, encoding: .utf8) } ?? ""
        }
        let name = value.trimmingCharacters(in: .whitespacesAndNewlines)
        return name.isEmpty ? fallback ?? "订阅" : String(name.prefix(120))
    }
}
