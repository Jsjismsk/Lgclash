import Foundation

@main
struct MacOfflineSelectionTests {
    @MainActor static func main() async throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let storage = try PrivateStorage(directory: directory)
        let runtime = MacProxyRuntime(storage: storage)
        let first = UUID().uuidString
        let second = UUID().uuidString
        let config = """
        proxies:
          - {name: A, type: socks5, server: 127.0.0.1, port: 19001}
          - {name: B, type: socks5, server: 127.0.0.1, port: 19002}
        proxy-groups:
          - {name: Route, type: select, proxies: [A, B]}
        rules:
          - MATCH,Route
        """
        let profiles = [first, second].map { ["id": $0, "content": config] }
        try storage.save(["profiles": profiles, "activeId": first] as [String: Any])
        _ = try await runtime.selectProxy(group: "Route", name: "B", profileID: first)
        let choice = MacProxySelections(storage: storage, profileID: first)
        precondition(choice?.read()["Route"] == "B")
        precondition(runtime.status["running"] as? Bool == false)
        precondition(runtime.status["systemProxy"] as? Bool == false)
        precondition(runtime.status["tun"] as? Bool == false)
        do {
            _ = try await runtime.selectProxy(group: "Route", name: "missing", profileID: first)
            fatalError("Invalid node was persisted")
        } catch { precondition(choice?.read()["Route"] == "B") }
        try storage.save(["profiles": profiles, "activeId": second] as [String: Any])
        do {
            _ = try await runtime.selectProxy(group: "Route", name: "A", profileID: first)
            fatalError("Stale profile changed a selection")
        } catch { precondition(choice?.read()["Route"] == "B") }
        let saved = try runtime.savedSelections(profileID: second) as? [String: [String: String]]
        precondition(saved?["selections"]?.isEmpty == true)
        _ = try await runtime.stop(interactive: false)
        print("Mac offline selection, invalid membership and profile isolation passed")
    }
}
