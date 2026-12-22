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
        let file = folder.appendingPathComponent("state.json")
        let delta = folder.appendingPathComponent("preferences.json")
        let checkpoint = try Data(contentsOf: file)
        try await storage.savePreferences(["mode":"rule","language":"en"])
        let after = try Data(contentsOf: file)
        let small = try Data(contentsOf: delta)
        precondition(checkpoint == after && small.count < 512)
        precondition(!String(decoding:small,as:UTF8.self).contains("example.invalid"))
        let cold = try PrivateStorage(directory:folder).load() as! [String:Any]
        precondition((cold["preferences"] as? [String:String])?["mode"] == "rule" && cold["_workspaceRevision"] == nil)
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
        // Simulate an interrupted full save, an invalid update, and an upgrade
        // from a previous release that only stored a single state file.
        do {
            try await storage.saveWorkspace(["profiles": [], "preferences": ["invalid":Double.nan]] as [String:Any])
            preconditionFailure("Invalid workspace must not replace a checkpoint")
        } catch {}
        let intact = try PrivateStorage(directory:folder).load() as! [String:Any]
        precondition((intact["preferences"] as? [String:String])?["mode"] == "rule")
        try await storage.saveWorkspace(["profiles":[profile],"activeId":id,"preferences":["mode":"global"]])
        try small.write(to:delta)
        let fresh = try PrivateStorage(directory:folder).load() as! [String:Any]
        precondition((fresh["preferences"] as? [String:String])?["mode"] == "global")
        let legacy = try JSONSerialization.data(withJSONObject:["profiles":[profile],"activeId":id,"preferences":["mode":"direct"]])
        try legacy.write(to:file, options:.atomic)
        let upgraded = try PrivateStorage(directory:folder)
        _ = try upgraded.load()
        try await upgraded.savePreferences(["mode":"rule"])
        try await upgraded.savePreferences(["mode":"global"])
        let migrated = try PrivateStorage(directory:folder).load() as! [String:Any]
        precondition((migrated["preferences"] as? [String:String])?["mode"] == "global")
        precondition(migrated["activeId"] as? String == id)
        print("Mac workspace preference isolation, rollback and drag event validation passed")
    }
}
