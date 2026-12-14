import SwiftUI
import UIKit
import WebKit

@main
struct LgclashApp: App {
    var body: some Scene {
        WindowGroup {
            if let index = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "Web") {
                LgclashWebView(index: index)
                    .ignoresSafeArea()
            } else {
                Text("缺少界面资源，请重新构建 Lgclash")
                    .padding()
            }
        }
    }
}

private struct LgclashWebView: UIViewRepresentable {
    let index: URL

    func makeCoordinator() -> Coordinator { Coordinator(index: index) }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.userContentController.addScriptMessageHandler(context.coordinator, contentWorld: .page, name: "lgclash")
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = context.coordinator
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.allowsBackForwardNavigationGestures = false
        view.loadFileURL(index, allowingReadAccessTo: index.deletingLastPathComponent())
        return view
    }

    func updateUIView(_ webView: WKWebView, context: Context) {}

    static func dismantleUIView(_ webView: WKWebView, coordinator: Coordinator) {
        webView.configuration.userContentController.removeScriptMessageHandler(forName: "lgclash", contentWorld: .page)
    }

    @MainActor
    final class Coordinator: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
        private let index: URL
        private let tunnel = TunnelController()

        init(index: URL) { self.index = index }

        func userContentController(_ userContentController: WKUserContentController,
                                   didReceive message: WKScriptMessage,
                                   replyHandler: @escaping (Any?, String?) -> Void) {
            guard message.frameInfo.isMainFrame, isAppPage(message.frameInfo.request.url),
                  let body = message.body as? [String: Any], let action = body["action"] as? String else {
                replyHandler(nil, "无法识别的本地请求")
                return
            }
            Task {
                do {
                    replyHandler(try await self.handle(action, body: body), nil)
                } catch {
                    replyHandler(nil, error.localizedDescription)
                }
            }
        }

        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            let url = navigationAction.request.url
            if isAppPage(url) {
                decisionHandler(.allow)
            } else {
                decisionHandler(.cancel)
                if let url, navigationAction.navigationType == .linkActivated, ["http", "https"].contains(url.scheme ?? "") {
                    UIApplication.shared.open(url)
                }
            }
        }

        private func isAppPage(_ url: URL?) -> Bool {
            guard let url, url.isFileURL else { return false }
            return url.standardizedFileURL.path == index.standardizedFileURL.path
        }

        private func storage() throws -> URL {
            let directory = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                                        appropriateFor: nil, create: true)
            return directory.appendingPathComponent("profiles.json")
        }

        private func handle(_ action: String, body: [String: Any]) async throws -> Any {
            switch action {
            case "status":
                return try await tunnel.status()
            case "start":
                guard let content = body["config"] as? String, content.utf8.count <= TunnelFiles.configurationLimit else {
                    throw BridgeError("VPN 启动需要有效的配置文件")
                }
                let mode = (body["mode"] as? String).flatMap(TunnelMode.init(rawValue:)) ?? .rule
                return try await tunnel.start(configuration: content, mode: mode)
            case "stop":
                return try await tunnel.stop()
            case "fetchProfile":
                return try await ProfileDownload.fetch(body["url"] as? String ?? "",
                                                       ageSecretKey: body["ageSecretKey"] as? String ?? "")
            case "normalizeProfile":
                guard let content = body["content"] as? String else {
                    throw BridgeError("没有提供配置内容")
                }
                let bytes: Data
                if body["encoding"] as? String == "base64" {
                    let encodedLimit = (TunnelFiles.configurationLimit + 2) / 3 * 4
                    guard content.utf8.count <= encodedLimit, let decoded = Data(base64Encoded: content) else {
                        throw BridgeError("无法读取配置文件或文件超过 4 MB")
                    }
                    bytes = decoded
                } else {
                    bytes = Data(content.utf8)
                }
                let result = try await ProfileImport.shared.normalize(bytes,
                                                                      ageSecretKey: body["ageSecretKey"] as? String ?? "")
                return ["content": result]
            case "loadData":
                let url = try storage()
                guard FileManager.default.fileExists(atPath: url.path) else { return NSNull() }
                return try JSONSerialization.jsonObject(with: Data(contentsOf: url))
            case "saveData":
                guard let value = body["data"] as? [String: Any], JSONSerialization.isValidJSONObject(value) else {
                    throw BridgeError("无法保存配置数据")
                }
                let data = try JSONSerialization.data(withJSONObject: value)
                guard data.count <= 64 * 1024 * 1024 else { throw BridgeError("本地配置数据超过 64 MB") }
                try writeProtected(data, at: storage())
                return NSNull()
            case "setMode":
                _ = try await tunnel.command(body)
                return try await tunnel.status()
            case "logs":
                let status = try await tunnel.status()
                guard status["running"] as? Bool == true else { return [[String: Any]]() }
                return try await tunnel.command(body)
            case "proxies", "selectProxy", "testProxy", "connections", "closeConnection", "rules":
                return try await tunnel.command(body)
            default:
                throw BridgeError("不支持的 Lgclash 操作")
            }
        }
    }
}
