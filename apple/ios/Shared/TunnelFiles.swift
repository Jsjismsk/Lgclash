import Foundation

struct BridgeError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

enum TunnelMode: String, Codable {
    case rule, global, direct
}

struct TunnelRequest: Codable {
    let configuration: String
    let mode: TunnelMode
}

struct TunnelState: Codable {
    var mode: TunnelMode
    let startedAt: Int64
}

enum TunnelFiles {
    static let configurationLimit = 4 * 1024 * 1024
    static var version: String { Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0.1.0" }

    static func directory() throws -> URL {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "LGAppGroup") as? String,
              !group.isEmpty,
              let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) else {
            throw BridgeError("无法访问 VPN 共享目录，请检查 App Groups 签名权限")
        }
        let directory = container.appendingPathComponent("Tunnel", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        return directory
    }

    static func prepareGeoData(_ home: URL) throws {
        let manager = FileManager.default
        try manager.createDirectory(at: home, withIntermediateDirectories: true)
        for name in ["Country.mmdb", "GeoSite.dat"] {
            let destination = home.appendingPathComponent(name)
            if manager.fileExists(atPath: destination.path) { continue }
            guard let source = Bundle.main.resourceURL?.appendingPathComponent("Geo").appendingPathComponent(name) else {
                throw BridgeError("Concord 地理规则资源缺失")
            }
            let pending = home.appendingPathComponent(".geo-\(UUID().uuidString)")
            defer { try? manager.removeItem(at: pending) }
            try manager.copyItem(at: source, to: pending)
            try manager.moveItem(at: pending, to: destination)
        }
    }

    static func store<Value: Encodable>(_ value: Value, as name: String) throws {
        try writeProtected(JSONEncoder().encode(value), at: directory().appendingPathComponent(name))
    }

    static func load<Value: Decodable>(_ type: Value.Type, from name: String) throws -> Value {
        try JSONDecoder().decode(type, from: Data(contentsOf: directory().appendingPathComponent(name)))
    }

    static func remove(_ name: String) {
        guard let directory = try? directory() else { return }
        try? FileManager.default.removeItem(at: directory.appendingPathComponent(name))
    }
}

func writeProtected(_ data: Data, at url: URL) throws {
    try data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
}
