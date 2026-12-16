// Compile beside a freshly built lgclash-core containing Mihomo.
// xcrun swiftc -swift-version 5 apple/macos/{MacSupport,MacProxySelections,tests/MacSubscriptionTests}.swift -o "$bin/MacSubscriptionTests"
import Darwin
import Foundation

private let address = "https://demo:example@subscription.invalid/signed?token=a%2Fb%2B%3D#display"
private let target = "https://subscription.invalid/signed?token=a%2Fb%2B%3D"
private let basic = "Basic " + Data("demo:example".utf8).base64EncodedString()
private let valid = Data("socks5://192.0.2.1:1080#Node".utf8)

private struct Reply {
    var url = target
    var auth: String? = basic
    var status = 200
    var headers: [String: String] = [:]
    var data = valid
}

// Intercept every URL, including redirect hops. No real account or network.
private final class SubscriptionStub: URLProtocol {
    static var replies: [Reply] = []
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        let reply = Self.replies.removeFirst()
        precondition(request.url?.absoluteString == reply.url)
        precondition(request.value(forHTTPHeaderField: "Authorization") == reply.auth)
        precondition(request.value(forHTTPHeaderField: "User-Agent") == "mihomo/1.19.35")
        precondition(request.value(forHTTPHeaderField: "Referer") == nil)
        let response = HTTPURLResponse(url: request.url!, statusCode: reply.status, httpVersion: "HTTP/1.1",
                                       headerFields: reply.headers)!
        if let redirect = reply.headers["Location"] {
            var next = request
            next.url = URL(string: redirect)
            client!.urlProtocol(self, wasRedirectedTo: next, redirectResponse: response)
            return
        }
        client!.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client!.urlProtocol(self, didLoad: reply.data)
        client!.urlProtocolDidFinishLoading(self)
    }
}

private func fetch(_ replies: [Reply], from source: String = address) async throws -> [String: Any] {
    SubscriptionStub.replies = replies
    defer { precondition(SubscriptionStub.replies.isEmpty) }
    return try await downloadSubscription(source, protocolClasses: [SubscriptionStub.self])
}

private func mustFail(_ replies: [Reply]) async {
    do { _ = try await fetch(replies); fatalError("Invalid download accepted") }
    catch let error as MacError { precondition(!error.message.contains("token=")) }
    catch { fatalError("Unexpected error \(error)") }
}

// A URLProtocol stub cannot prove CFNetwork honored the proxy settings.
// Accept only a loopback CONNECT, and reject it before TLS or any export.
private func verifyMixedPort() async {
    let listener = socket(AF_INET, SOCK_STREAM, 0)
    precondition(listener >= 0)
    defer { close(listener) }
    var local = sockaddr_in()
    local.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
    local.sin_family = sa_family_t(AF_INET)
    local.sin_addr.s_addr = inet_addr("127.0.0.1")
    var length = socklen_t(local.sin_len)
    withUnsafeMutablePointer(to: &local) { pointer in
        pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
            precondition(bind(listener, $0, length) == 0)
            precondition(getsockname(listener, $0, &length) == 0)
        }
    }
    precondition(listen(listener, 1) == 0)
    let capture = Task.detached {
        var pending = pollfd(fd: listener, events: Int16(POLLIN), revents: 0)
        guard poll(&pending, 1, 4_000) == 1 else { return "" }
        let client = accept(listener, nil, nil)
        guard client >= 0 else { return "" }
        defer { close(client) }
        var headers = ""
        var buffer = [UInt8](repeating: 0, count: 2048)
        pending.fd = client
        while !headers.contains("\r\n\r\n"), headers.count < 8192, poll(&pending, 1, 2_000) == 1 {
            let count = recv(client, &buffer, buffer.count, 0)
            if count <= 0 { break }
            headers += String(decoding: buffer.prefix(count), as: UTF8.self)
        }
        let response = "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        _ = response.withCString { send(client, $0, response.utf8.count, 0) }
        return headers
    }
    do {
        _ = try await downloadSubscription(address, mixedPort: Int(UInt16(bigEndian: local.sin_port)))
        fatalError("Proxy refusal bypassed")
    } catch {
        precondition(!error.localizedDescription.contains("token="))
    }
    let headers = await capture.value
    precondition(headers.hasPrefix("CONNECT subscription.invalid:443 "))
    precondition(!headers.contains("token=") && !headers.contains(basic))
}

@main
struct MacSubscriptionTests {
    static func main() async throws {
        await verifyMixedPort()
        let directSettings = try subscriptionConfiguration(mixedPort: nil)
        precondition(directSettings.timeoutIntervalForResource == 20)
        precondition(directSettings.connectionProxyDictionary?["HTTPSEnable"] as? Int == 0)
        let activeSettings = try subscriptionConfiguration(mixedPort: 17897)
        precondition(activeSettings.connectionProxyDictionary?["HTTPSProxy"] as? String == "127.0.0.1")
        precondition(activeSettings.connectionProxyDictionary?["HTTPSPort"] as? Int == 17897)
        precondition(activeSettings.connectionProxyDictionary?["HTTPSEnable"] as? Int == 1)
        precondition((try? subscriptionConfiguration(mixedPort: 0)) == nil)
        let title = Data("测试订阅".utf8).base64EncodedString().replacingOccurrences(of: "=", with: "")
        let quota = "upload=10; download=20; total=100"
        let result = try await fetch([
            Reply(headers: ["Profile-Title": "base64:" + title, "Subscription-Userinfo": quota])
        ])
        precondition(result["name"] as? String == "测试订阅" && result["userInfo"] as? String == quota)
        precondition((result["content"] as? String)?.contains("Node") == true)

        let signed = "https://subscription.invalid:2096/home/%F0%9F%87%BA%F0%9F%87%B3?token=a%2Fb%2B%3D"
        _ = try await fetch([Reply(url: signed, auth: nil)], from: signed)
        let percentCredentials = "Basic " + Data("demo:one:two /".utf8).base64EncodedString()
        _ = try await fetch(
            [Reply(url: target, auth: percentCredentials)],
            from: address.replacingOccurrences(of: "demo:example@", with: "demo:one%3Atwo%20%2F@")
        )

        let redirected = try await fetch([
            Reply(status: 302, headers: ["Location": "https://subscription.invalid/node", "X-Amz-Meta-Subscription-Userinfo": quota]),
            Reply(url: "https://subscription.invalid/node", status: 307, headers: ["Location": "https://cdn.invalid/list"]),
            Reply(url: "https://cdn.invalid/list", auth: nil, headers: ["Content-Disposition": "attachment; filename=list.yaml"])
        ])
        precondition(redirected["name"] as? String == "list.yaml" && redirected["userInfo"] as? String == quota)
        _ = try await fetch([
            Reply(status: 302, headers: ["Location": "https://cdn.invalid/list"]),
            Reply(url: "https://cdn.invalid/list", auth: nil, status: 307, headers: ["Location": target]),
            Reply(auth: nil)
        ])

        var gb = Data("socks5://192.0.2.1:1080#".utf8)
        gb.append(contentsOf: [0xC9, 0xCF, 0xBA, 0xA3]) // 上海
        let legacy = try await fetch([Reply(headers: ["Content-Type": "text/plain; charset=GB18030"], data: gb)])
        precondition((legacy["content"] as? String)?.contains("上海") == true)

        await mustFail([Reply(status: 401)])
        await mustFail([Reply(status: 403)])
        await mustFail([Reply(data: Data("<html>\nsocks5://192.0.2.1:80\n</html>".utf8))])
        await mustFail([Reply(status: 206)])
        await mustFail([Reply(headers: ["Content-Length": String(maxProfileBytes + 1)])])
        await mustFail([Reply(status: 301, headers: ["Location": "http://cdn.invalid/list"])])
        await mustFail([Reply(data: Data("proxies: []\nrules: [\"MATCH,DIRECT\"]".utf8))])
        let encoded = try await fetch([Reply(data: valid.base64EncodedData())])
        precondition((encoded["content"] as? String)?.contains("Node") == true)

        let file = try await normalizeSubscription(valid.base64EncodedString(), encoding: "base64", ageSecretKey: nil)
        precondition(file["content"]?.contains("Node") == true)
        let direct = try await normalizeSubscription("rules: [\"MATCH,DIRECT\"]", encoding: nil, ageSecretKey: nil)
        precondition(direct["content"]?.contains("MATCH,DIRECT") == true)
        let image = Data([137, 80, 78, 71, 13, 10, 26, 10])
        SubscriptionStub.replies = [Reply(auth: nil, data: image)]
        let icon = try await downloadGroupIcon(target, mixedPort: nil, protocolClasses: [SubscriptionStub.self])
        precondition(icon["data"] == image.base64EncodedString() && SubscriptionStub.replies.isEmpty)
        for invalid in [address, "https://127.0.0.1/a", "https://gateway.local/a", "file:///secret"] {
            let rejected = try? await downloadGroupIcon(invalid, mixedPort: nil, protocolClasses: [SubscriptionStub.self])
            precondition(rejected == nil)
        }
        print("macOS subscription download and import tests passed")
    }
}
