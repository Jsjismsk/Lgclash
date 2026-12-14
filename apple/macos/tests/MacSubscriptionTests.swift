// Compile beside a freshly built lgclash-core and its matching concord binary.
// xcrun swiftc -swift-version 5 apple/macos/{MacSupport,MacProxySelections,tests/MacSubscriptionTests}.swift -o "$bin/MacSubscriptionTests"
import Foundation

private let address = "https://demo:example@subscription.invalid/signed?token=a%2Fb%2B%3D#display"
private let target = "https://subscription.invalid/signed?token=a%2Fb%2B%3D"
private let basic = "Basic " + Data("demo:example".utf8).base64EncodedString()
private let valid = Data("socks5://192.0.2.1:1080#Node".utf8)

private struct Reply {
    var url = target
    var auth: String? = basic
    var agent = "mihomo/1.19.35"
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
        precondition(request.value(forHTTPHeaderField: "User-Agent") == reply.agent)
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

private func fetch(_ replies: [Reply]) async throws -> [String: Any] {
    SubscriptionStub.replies = replies
    defer { precondition(SubscriptionStub.replies.isEmpty) }
    return try await downloadSubscription(address, protocolClasses: [SubscriptionStub.self])
}

private func mustFail(_ replies: [Reply]) async {
    do { _ = try await fetch(replies); fatalError("Invalid download accepted") }
    catch let error as MacError { precondition(!error.message.contains("token=")) }
    catch { fatalError("Unexpected error \(error)") }
}

@main
struct MacSubscriptionTests {
    static func main() async throws {
        let title = Data("测试订阅".utf8).base64EncodedString().replacingOccurrences(of: "=", with: "")
        let quota = "upload=10; download=20; total=100"
        let result = try await fetch([
            Reply(status: 403),
            Reply(agent: "Clash.Meta", data: Data("<html>\nsocks5://192.0.2.1:80\n</html>".utf8)),
            Reply(agent: "Clash", headers: ["Profile-Title": "base64:" + title, "Subscription-Userinfo": quota])
        ])
        precondition(result["name"] as? String == "测试订阅" && result["userInfo"] as? String == quota)
        precondition((result["content"] as? String)?.contains("Node") == true)

        let redirected = try await fetch([
            Reply(status: 302, headers: ["Location": "https://subscription.invalid/node", "X-Amz-Meta-Subscription-Userinfo": quota]),
            Reply(url: "https://subscription.invalid/node", status: 307, headers: ["Location": "https://cdn.invalid/list"]),
            Reply(url: "https://cdn.invalid/list", auth: nil, headers: ["Content-Disposition": "attachment; filename=list.yaml"])
        ])
        precondition(redirected["name"] as? String == "list.yaml" && redirected["userInfo"] as? String == quota)

        var gb = Data("socks5://192.0.2.1:1080#".utf8)
        gb.append(contentsOf: [0xC9, 0xCF, 0xBA, 0xA3]) // 上海
        let legacy = try await fetch([Reply(headers: ["Content-Type": "text/plain; charset=GB18030"], data: gb)])
        precondition((legacy["content"] as? String)?.contains("上海") == true)

        await mustFail([Reply(status: 401)])
        await mustFail([Reply(status: 206)])
        await mustFail([Reply(headers: ["Content-Length": String(maxProfileBytes + 1)])])
        await mustFail([Reply(status: 301, headers: ["Location": "http://cdn.invalid/list"])])
        await mustFail(["mihomo/1.19.35", "Clash.Meta", "Clash"].map {
            Reply(agent: $0, data: Data("proxies: []\nrules: [\"MATCH,DIRECT\"]".utf8))
        })

        let file = try await normalizeSubscription(valid.base64EncodedString(), encoding: "base64", ageSecretKey: nil)
        precondition(file["content"]?.contains("Node") == true)
        let direct = try await normalizeSubscription("rules: [\"MATCH,DIRECT\"]", encoding: nil, ageSecretKey: nil)
        precondition(direct["content"]?.contains("MATCH,DIRECT") == true)
        print("macOS subscription download and import tests passed")
    }
}
