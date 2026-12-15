// From the repository root:
// xcrun swiftc -swift-version 5 apple/macos/{MacSupport,MacProxySelections,MacUpdates,tests/MacUpdatesTests}.swift -o /tmp/MacUpdatesTests && /tmp/MacUpdatesTests
import CryptoKit
import Foundation

private let endpoint = "https://api.github.com/repos/Jsjismsk/Lgclash/releases?per_page=100&page="
private let name = "Lgclash-0.10.0-macOS-universal.dmg"
private let asset = "https://github.com/Jsjismsk/Lgclash/releases/download/v0.10.0/\(name)"
private let image = Data(repeating: 42, count: 1024 * 1024 + 31)
private let digest = SHA256.hash(data: image).map { String(format: "%02x", $0) }.joined()

private struct Reply {
    let address: String
    let body: Data
    var status = 200
    var headers: [String: String] = [:]
}

// Each test supplies a strict sequence of canned responses. No request can leave this protocol.
private final class GitHubStub: URLProtocol {
    static var replies: [Reply] = []
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        let reply = Self.replies.removeFirst()
        precondition(request.url?.absoluteString == reply.address, "Unexpected URL \(String(describing: request.url))")
        let response = HTTPURLResponse(url: request.url!, statusCode: reply.status, httpVersion: "HTTP/1.1", headerFields: reply.headers)!
        if let redirect = reply.headers["Location"] {
            client!.urlProtocol(self, wasRedirectedTo: URLRequest(url: URL(string: redirect)!), redirectResponse: response)
            return
        }
        client!.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        let midpoint = reply.body.count / 2
        client!.urlProtocol(self, didLoad: reply.body.prefix(midpoint))
        client!.urlProtocol(self, didLoad: reply.body.suffix(from: midpoint))
        client!.urlProtocolDidFinishLoading(self)
    }
}

private func release(_ tag: String = "v0.10.0", draft: Bool = false, beta: Bool = false,
                     changes: [String: Any] = [:], duplicate: Bool = false) -> [String: Any] {
    var dmg: [String: Any] = ["name": name, "browser_download_url": asset, "state": "uploaded",
                              "size": image.count, "digest": "sha256:\(digest)"]
    dmg.merge(changes) { _, new in new }
    return ["tag_name": tag, "draft": draft, "prerelease": beta, "assets": duplicate ? [dmg, dmg] : [dmg]]
}

private func page(_ releases: [[String: Any]], number: Int = 1, more: Bool = false) -> Reply {
    Reply(address: endpoint + String(number), body: try! JSONSerialization.data(withJSONObject: releases),
          headers: more ? ["Link": "<https://example.invalid/wrong>; rel=\"next\""] : [:])
}

private func mustFail(_ message: String? = nil, _ body: () async throws -> [String: Any]) async {
    do { _ = try await body(); fatalError("Expected update failure") }
    catch let error as MacError { if let message { precondition(error.message == message) } }
    catch { fatalError("Unexpected error \(error)") }
}

@main
struct MacUpdatesTests {
    @MainActor
    static func main() async throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let cached = directory.appendingPathComponent(name)
        var opened: [URL] = []
        func updater() -> MacUpdates {
            MacUpdates(currentVersion: "0.9.99", directory: directory, protocolClasses: [GitHubStub.self]) {
                opened.append($0)
            }
        }
        let updates = updater()
        for invalid in ["../0.10.0", "0.10.0-beta", "v0.10.0", "00.10.0", "0.10.0\n", "0.9.99", "0.9.1"] {
            await mustFail { try await updates.downloadUpdate(invalid) }
            await mustFail { try await updates.openUpdate(invalid) }
        }

        GitHubStub.replies = [
            Reply(address: endpoint + "1", body: Data(), status: 403, headers: ["X-RateLimit-Remaining": "0"]),
            Reply(address: endpoint + "1", body: Data(), status: 503),
            Reply(address: endpoint + "1", body: Data("{}".utf8)),
            Reply(address: endpoint + "1", body: Data(), status: 302, headers: ["Location": "https://example.invalid/releases"]),
        ]
        await mustFail("检查更新过于频繁，请稍后重试。") { try await updates.checkUpdate() }
        await mustFail("无法访问 GitHub 更新，请检查网络后重试。") { try await updates.checkUpdate() }
        await mustFail("GitHub 更新信息无效。") { try await updates.checkUpdate() }
        await mustFail("无法访问 GitHub 更新，请检查网络后重试。") { try await updates.checkUpdate() }

        var androidOnly = release("v9.0.0")
        androidOnly["assets"] = [["name": "Lgclash-v9.0.0-android-arm64-v8a.apk"]]
        let excluded = [androidOnly, release("macos-v0.9.1"), release("macos-v9.0.0"), release("v2.0.0", draft: true), release("v3.0.0", beta: true),
                        release("v4.0.0-rc1"), release("v06.0.0"), release("v1.2.3.4")]
        GitHubStub.replies = [page(excluded)]
        let none = try await updates.checkUpdate()
        precondition(none["latestVersion"] as? String == "0.9.99" && none["available"] as? Bool == false && none["releaseUrl"] == nil)
        GitHubStub.replies = [page(excluded + [release("v0.9.0")], more: true),
                              page([release(), release("v0.9.100")], number: 2)]
        let latest = try await updates.checkUpdate()
        precondition(latest["latestVersion"] as? String == "0.10.0" && latest["assetSize"] as? Int == image.count)
        precondition(latest["available"] as? Bool == true && latest["ready"] as? Bool == false)
        GitHubStub.replies = [page([release(), release("v0.11.0")])]
        await mustFail { try await updates.downloadUpdate("0.10.0") }

        let invalidAssets: [[String: Any]] = [
            ["name": "Lgclash-0.10.0-macOS-arm64.dmg"], ["browser_download_url": asset + "?untrusted"],
            ["state": "new"], ["digest": NSNull()], ["digest": digest], ["digest": "sha256:" + String(repeating: "g", count: 64)],
            ["size": 0], ["size": 256 * 1024 * 1024 + 1],
        ]
        for invalid in invalidAssets.map({ release(changes: $0) }) + [release(duplicate: true)] {
            GitHubStub.replies = [page([invalid])]
            await mustFail { try await updates.checkUpdate() }
        }

        let metadata = page([release()])
        for bad in [Reply(address: asset, body: Data(repeating: 1, count: image.count)),
                    Reply(address: asset, body: image + Data([0])), Reply(address: asset, body: image.dropLast()),
                    Reply(address: asset, body: image, headers: ["Content-Length": "10"]),
                    Reply(address: asset, body: Data(), status: 302, headers: ["Location": "https://example.invalid/file"])] {
            GitHubStub.replies = [metadata, bad]
            await mustFail { try await updates.downloadUpdate("0.10.0") }
            let files = try FileManager.default.contentsOfDirectory(atPath: directory.path)
            precondition(files.isEmpty)
        }

        let abandoned = directory.appendingPathComponent(UUID().uuidString + ".part")
        try image.write(to: abandoned)
        try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSinceNow: -7200)], ofItemAtPath: abandoned.path)
        let redirect = "https://release-assets.githubusercontent.com/fixture"
        GitHubStub.replies = [metadata,
                              Reply(address: asset, body: Data(), status: 302, headers: ["Location": redirect]),
                              Reply(address: redirect, body: image)]
        let download = try await updates.downloadUpdate("0.10.0")
        precondition(download["ready"] as? Bool == true && opened.isEmpty)
        precondition(!FileManager.default.fileExists(atPath: abandoned.path))
        let quarantine = try cached.resourceValues(forKeys: [.quarantinePropertiesKey]).quarantineProperties
        precondition(quarantine != nil)
        let restarted = updater()
        await mustFail { try await restarted.openUpdate("0.10.0") }
        GitHubStub.replies = [metadata, metadata]
        let fromCache = try await restarted.checkUpdate()
        precondition(fromCache["ready"] as? Bool == true)
        _ = try await restarted.downloadUpdate("0.10.0")
        precondition(GitHubStub.replies.isEmpty && opened.isEmpty)
        _ = try await restarted.openUpdate("0.10.0")
        precondition(opened == [cached])
        try Data(repeating: 1, count: image.count).write(to: cached)
        await mustFail { try await restarted.openUpdate("0.10.0") }
        GitHubStub.replies = [metadata]
        let corrupt = try await restarted.checkUpdate()
        precondition(corrupt["ready"] as? Bool == false && opened == [cached])
        let other = directory.appendingPathComponent("unrelated.dmg")
        try image.write(to: other)
        try FileManager.default.removeItem(at: cached)
        await mustFail("安装包缓存已清理，请重新下载。") { try await restarted.openUpdate("0.10.0") }
        try FileManager.default.createSymbolicLink(at: cached, withDestinationURL: other)
        await mustFail("安装包完整性校验失败，请重新下载。") { try await restarted.openUpdate("0.10.0") }
        GitHubStub.replies = [metadata, Reply(address: asset, body: image)]
        _ = try await restarted.downloadUpdate("0.10.0")
        let repaired = try cached.resourceValues(forKeys: [.isRegularFileKey])
        precondition(repaired.isRegularFile == true && FileManager.default.fileExists(atPath: other.path))
        print("MacUpdates tests passed")
    }
}
