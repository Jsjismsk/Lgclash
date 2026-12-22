import AppKit
import Darwin
import ServiceManagement
import UniformTypeIdentifiers
import WebKit

@MainActor
private final class MacApp: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate,
                            WKScriptMessageHandlerWithReply {
    private var runtime: MacProxyRuntime?
    private let updates = MacUpdates()
    private var storage: PrivateStorage?
    private var webRoot: URL?
    private var window: NSWindow?
    private var english = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        do {
            let storage = try PrivateStorage()
            self.storage = storage
            if let saved = try? storage.load() { english = usesEnglish(saved) }
            runtime = MacProxyRuntime(storage: storage)
            guard let root = Bundle.main.resourceURL?.appendingPathComponent("Web", isDirectory: true) else {
                throw MacError("无法定位应用界面。")
            }
            let page = root.appendingPathComponent("index.html")
            guard FileManager.default.fileExists(atPath: page.path) else { throw MacError("未找到应用界面。") }
            webRoot = root.standardizedFileURL.resolvingSymlinksInPath()
            let config = WKWebViewConfiguration()
            config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "lgclash")
            let view = WKWebView(frame: .zero, configuration: config)
            view.navigationDelegate = self
            view.uiDelegate = self
            view.allowsBackForwardNavigationGestures = false
            view.loadFileURL(page, allowingReadAccessTo: root)

            let frame = NSRect(x: 0, y: 0, width: 1110, height: 760)
            let window = WorkspaceWindow(contentRect: frame, styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                                  backing: .buffered, defer: false)
            window.title = "Lgclash"
            window.titleVisibility = .hidden
            window.titlebarAppearsTransparent = true
            window.titlebarSeparatorStyle = .none
            window.minSize = NSSize(width: 420, height: 560)
            window.contentView = view
            window.isReleasedWhenClosed = false
            window.setFrameAutosaveName("LgclashMain")
            if !window.setFrameUsingName("LgclashMain") { window.center() }
            self.window = window
            installMenus()
            showWindow()
        } catch {
            let alert = NSAlert(error: error)
            alert.runModal()
            NSApp.terminate(nil)
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showWindow()
        return true
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard let runtime else { return .terminateNow }
        Task {
            do {
                _ = try await runtime.stop()
                sender.reply(toApplicationShouldTerminate: true)
            } catch {
                let alert = NSAlert(error: error)
                alert.runModal()
                sender.reply(toApplicationShouldTerminate: false)
            }
        }
        return .terminateLater
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let allowed = navigationAction.targetFrame?.isMainFrame == true && isLocalPage(navigationAction.request.url)
        decisionHandler(allowed ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        guard frame.isMainFrame, isLocalPage(frame.request.url), let window else {
            completionHandler(nil)
            return
        }
        let panel = NSOpenPanel()
        panel.title = localized("选择文件", "Choose File")
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.allowedContentTypes = [.yaml, .json, .plainText, .gzip]
            + ["age", "asc", "zlib"].compactMap { UTType(filenameExtension: $0) }
        panel.beginSheetModal(for: window) { result in
            completionHandler(result == .OK ? panel.urls : nil)
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, isLocalPage(message.frameInfo.request.url),
              let args = message.body as? [String: Any], let action = args["action"] as? String else {
            replyHandler(nil, "无效的应用请求。")
            return
        }
        if action == "dragWindow" {
            if let x = args["x"] as? NSNumber, let y = args["y"] as? NSNumber {
                (window as? WorkspaceWindow)?.dragFromWebContent(x: x.doubleValue, y: y.doubleValue)
            }
            replyHandler(nil, nil)
            return
        }
        Task {
            do {
                replyHandler(try await invoke(action, args: args), nil)
            } catch {
                replyHandler(nil, error.localizedDescription)
            }
        }
    }

    private func isLocalPage(_ url: URL?) -> Bool {
        guard let url, url.isFileURL, let webRoot else { return false }
        let page = webRoot.appendingPathComponent("index.html").path
        return url.standardizedFileURL.resolvingSymlinksInPath().path == page
    }

    private func invoke(_ action: String, args: [String: Any]) async throws -> Any {
        guard let runtime, let storage else { throw MacError("代理应用尚未就绪。") }
        func string(_ key: String) throws -> String {
            guard let value = args[key] as? String else { throw MacError("应用请求参数不完整。") }
            return value
        }
        switch action {
        case "status": return runtime.status
        case "checkUpdate": return try await updates.checkUpdate()
        case "downloadUpdate": return try await updates.downloadUpdate(try string("version"))
        case "openUpdate": return try await updates.openUpdate(try string("version"))
        case "start": return try await runtime.start(args)
        case "stop": return try await runtime.stop()
        case "installTunService": return try await runtime.manageTunService(remove: false)
        case "removeTunService": return try await runtime.manageTunService(remove: true)
        case "openTunSettings":
            SMAppService.openSystemSettingsLoginItems()
            return NSNull()
        case "setMode": return try await runtime.setMode(string("mode"))
        case "setSystemProxy":
            guard let enabled = args["enabled"] as? Bool else { throw MacError("缺少系统代理开关状态。") }
            return try runtime.setSystemProxy(enabled)
        case "proxies": return try await runtime.proxies()
        case "savedSelections": return try runtime.savedSelections(profileID: string("profileId"))
        case "selectProxy":
            return try await runtime.selectProxy(group: string("group"), name: string("name"),
                                                 profileID: args["profileId"] as? String)
        case "setFailoverGroup": return try await runtime.setFailoverGroup(string("group"))
        case "testProxy": return try await runtime.testProxy(name: string("name"), profileID: args["profileId"] as? String)
        case "runtimeProfile": return try await runtime.runtimeProfile()
        case "connections": return try await runtime.connections()
        case "closeConnection": return try await runtime.closeConnection(id: args["id"] as? String)
        case "sessionLimits":
            guard let query = args["query"] as? [String: Any] else { throw MacError("自动断开参数无效。") }
            return try await runtime.sessionLimits(query)
        case "trafficWindow":
            guard let query = args["query"] as? [String: Any] else { throw MacError("缺少流量查询参数。") }
            return try await runtime.trafficWindow(query)
        case "inspectRules":
            guard let query = args["query"] as? [String: Any] else { throw MacError("请输入规则查询条件。") }
            return try await runtime.inspectRules(query)
        case "sharing": return try await runtime.sharing(args)
        case "rules": return try await runtime.rules()
        case "logs": return runtime.logs()
        case "fetchProfile":
            let snapshot = runtime.status
            return try await downloadSubscription(string("url"), ageSecretKey: args["ageSecretKey"] as? String,
                                                  mixedPort: snapshot["running"] as? Bool == true ? snapshot["mixedPort"] as? Int : nil)
        case "normalizeProfile":
            return try await normalizeSubscription(string("content"), encoding: args["encoding"] as? String,
                                                   ageSecretKey: args["ageSecretKey"] as? String)
        case "previewProfile":
            guard let overrides = args["overrides"] as? [String: Any] else {
                throw MacError("配置覆写格式无效或超出大小限制。")
            }
            return try await previewProfileOverrides(string("content"), overrides: overrides)
        case "loadData": return try storage.load()
        case "saveData", "savePreferences":
            let preferredEnglish: Bool
            if action == "savePreferences" {
                guard let prefs = args["preferences"] as? [String: Any] else { throw MacError("缺少应用设置。") }
                try await storage.savePreferences(prefs)
                preferredEnglish = prefs["language"] as? String == "en"
            } else {
                guard let data = args["data"] else { throw MacError("缺少应用数据。") }
                try await storage.saveWorkspace(data)
                preferredEnglish = usesEnglish(data)
            }
            if english != preferredEnglish {
                english = preferredEnglish
                installMenus()
            }
            return NSNull()
        default: throw MacError("此版本不支持请求的操作。")
        }
    }

    private func usesEnglish(_ data: Any) -> Bool {
        let settings = (data as? [String: Any])?["preferences"] as? [String: Any]
        return settings?["language"] as? String == "en"
    }

    private func localized(_ chinese: String, _ englishText: String) -> String {
        english ? englishText : chinese
    }

    private func installMenus() {
        let bar = NSMenu()
        NSApp.mainMenu = bar
        let appMenu = NSMenu(title: "Lgclash")
        bar.addItem(NSMenuItem(title: "Lgclash", action: nil, keyEquivalent: ""))
        bar.items[0].submenu = appMenu
        appMenu.addItem(withTitle: localized("关于 Lgclash", "About Lgclash"), action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)),
                        keyEquivalent: "")
        let update = appMenu.addItem(withTitle: localized("检查更新…", "Check for Updates…"),
                                     action: #selector(checkForUpdates), keyEquivalent: "")
        update.target = self
        appMenu.addItem(.separator())
        let show = appMenu.addItem(withTitle: localized("显示窗口", "Show Window"), action: #selector(showWindow), keyEquivalent: "1")
        show.target = self
        appMenu.addItem(withTitle: localized("隐藏 Lgclash", "Hide Lgclash"), action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: localized("退出 Lgclash", "Quit Lgclash"), action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")

        let edit = NSMenu(title: localized("编辑", "Edit"))
        let editItem = NSMenuItem(title: localized("编辑", "Edit"), action: nil, keyEquivalent: "")
        editItem.submenu = edit
        bar.addItem(editItem)
        edit.addItem(withTitle: localized("撤销", "Undo"), action: Selector(("undo:")), keyEquivalent: "z")
        edit.addItem(withTitle: localized("剪切", "Cut"), action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: localized("复制", "Copy"), action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: localized("粘贴", "Paste"), action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: localized("全选", "Select All"), action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        let find = edit.addItem(withTitle: localized("在当前列表中搜索", "Find in Current List"),
                                action: #selector(findInList), keyEquivalent: "f")
        find.target = self
        let quick = edit.addItem(withTitle: localized("快速前往", "Quick Open"), action: #selector(quickOpen), keyEquivalent: "k")
        quick.target = self
    }

    @objc private func quickOpen() {
        guard let view=window?.contentView as? WKWebView, isLocalPage(view.url) else {return}
        view.evaluateJavaScript("window.dispatchEvent(new Event('lg:commands'))")
    }

    @objc private func findInList() {
        guard let view = window?.contentView as? WKWebView, isLocalPage(view.url) else { return }
        view.evaluateJavaScript("window.dispatchEvent(new Event('lgclash:find'))")
    }

    @objc private func checkForUpdates() {
        showWindow()
        guard let view = window?.contentView as? WKWebView, isLocalPage(view.url) else { return }
        view.evaluateJavaScript("window.dispatchEvent(new Event('lgclash:check-update'))")
    }

    @objc private func showWindow() {
        window?.makeKeyAndOrderFront(nil)
        if #available(macOS 14.0, *) { NSApp.activate() } else { NSApp.activate(ignoringOtherApps: true) }
    }
}

umask(0o077)
signal(SIGPIPE, SIG_IGN)
MainActor.assumeIsolated {
    let app = NSApplication.shared
    let delegate = MacApp()
    app.setActivationPolicy(.regular)
    app.delegate = delegate
    app.run()
}
