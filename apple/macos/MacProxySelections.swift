import Darwin
import Foundation

// The host keeps a separate selection map for each Mihomo profile. Keep them separate from the
// subscription so a refresh or a change to TUN does not reset the user's pick.
@MainActor
struct MacProxySelections {
    let file: URL

    init?(storage: PrivateStorage, profileID: String?) {
        guard let profileID, let id = UUID(uuidString: profileID) else { return nil }
        file = storage.directory.appendingPathComponent("selection-\(id.uuidString).json")
    }

    func read() -> [String: String] {
        (try? JSONDecoder().decode([String: String].self, from: Data(contentsOf: file))) ?? [:]
    }

    func save(group: String, name: String) throws {
        var selections = read()
        selections[group] = name
        let data = try JSONEncoder().encode(selections)
        try data.write(to: file, options: .atomic)
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file.path)
    }

    func remove() {
        // Never recurse if the expected file has been replaced with a directory.
        _ = unlink(file.path)
    }
}
