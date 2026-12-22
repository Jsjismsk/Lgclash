import AppKit

@main
struct MacWorkspaceTests {
    @MainActor static func main() async throws {
        let p=NSPoint(x: 21, y: 32)
        precondition(WorkspaceWindow.acceptsPress(point:p,expected:p,age:0.1,buttons:1,fullScreen:false))
        precondition(!WorkspaceWindow.acceptsPress(point:p,expected:.zero,age:0.1,buttons:1,fullScreen:false))
        precondition(!WorkspaceWindow.acceptsPress(point:p,expected:p,age:1,buttons:1,fullScreen:false))
        precondition(!WorkspaceWindow.acceptsPress(point:p,expected:p,age:0.1,buttons:0,fullScreen:false))
        precondition(!WorkspaceWindow.acceptsPress(point:p,expected:p,age:0.1,buttons:1,fullScreen:true))
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let storage = try PrivateStorage(directory: folder)
        try await storage.savePreferences(["language":"zh"])
        let empty = try storage.load() as! [String: Any]
        precondition((empty["profiles"] as? [Any])?.count == 0)
        let id = UUID().uuidString
        let content = String(repeating:"x",count: 2 * 1024 * 1024)
        let profile: [String: Any] = ["id":id, "content":content,"favoriteNodes":["Alpha"],"source":"https://example.invalid/sub"]
        try await storage.saveWorkspace(["activeId":id,"profiles":[profile],"preferences":["mode":"direct"]])
        try await storage.savePreferences(["mode":"rule","language":"en"])
        let result = try storage.load() as! [String: Any]
        precondition((result["preferences"] as? [String:String])?["mode"] == "rule")
        precondition(result["activeId"] as? String == id && storage.activeProfile?.config == content)
        let row = (result["profiles"] as! [[String:Any]])[0]
        precondition(row["favoriteNodes"] as? [String] == ["Alpha"])
        precondition(row["source"] as? String == "https://example.invalid/sub")
        do {
            try await storage.savePreferences(["invalid":Double.nan])
            preconditionFailure("Invalid JSON must not commit")
        } catch {}
        let previous = try storage.load() as! [String:Any]
        precondition((previous["preferences"] as? [String:String])?["mode"] == "rule")
        print("Mac workspace preference isolation, rollback and drag event validation passed")
    }
}
