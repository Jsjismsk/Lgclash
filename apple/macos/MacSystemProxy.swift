import Foundation
import Security
import SystemConfiguration

final class MacSystemProxy {
    private let snapshot: URL
    private var authorization: AuthorizationRef?

    private static let keyGroups: [[String]] = [
        [kSCPropNetProxiesHTTPEnable, kSCPropNetProxiesHTTPProxy, kSCPropNetProxiesHTTPPort].map { $0 as String },
        [kSCPropNetProxiesHTTPSEnable, kSCPropNetProxiesHTTPSProxy, kSCPropNetProxiesHTTPSPort].map { $0 as String },
        [kSCPropNetProxiesSOCKSEnable, kSCPropNetProxiesSOCKSProxy, kSCPropNetProxiesSOCKSPort].map { $0 as String },
        [kSCPropNetProxiesProxyAutoConfigEnable as String],
        [kSCPropNetProxiesProxyAutoDiscoveryEnable as String],
    ]

    init(snapshot: URL) {
        self.snapshot = snapshot
    }

    deinit {
        if let authorization { AuthorizationFree(authorization, []) }
    }

    var enabled: Bool { FileManager.default.fileExists(atPath: snapshot.path) }

    func enable(port: Int) throws {
        if enabled { try restore(interactive: true) }
        try withPreferences(interactive: true) { preferences in
            guard let currentSet = SCNetworkSetCopyCurrent(preferences),
                  let services = SCNetworkSetCopyServices(currentSet) as? [SCNetworkService] else {
                throw MacError("无法读取当前网络位置的代理设置。")
            }
            let applied = Self.appliedValues(port: port)
            let keys = Set(applied.keys)
            var previousByService: [String: [String: Any]] = [:]
            for service in services where SCNetworkServiceGetEnabled(service) {
                guard let identifier = SCNetworkServiceGetServiceID(service) as String?,
                      let proxy = SCNetworkServiceCopyProtocol(service, kSCNetworkProtocolTypeProxies),
                      SCNetworkProtocolGetEnabled(proxy) else { continue }
                var values = SCNetworkProtocolGetConfiguration(proxy) as? [String: Any] ?? [:]
                previousByService[identifier] = values.filter { keys.contains($0.key) }
                values.merge(applied) { _, replacement in replacement }
                guard SCNetworkProtocolSetConfiguration(proxy, values as CFDictionary) else {
                    throw MacError("无法更新网络服务的代理设置。")
                }
            }
            guard !previousByService.isEmpty else { throw MacError("当前网络位置没有启用的代理服务。") }
            let data = try PropertyListSerialization.data(
                fromPropertyList: ["port": port, "services": previousByService],
                format: .binary, options: 0
            )
            try data.write(to: snapshot, options: .atomic)
            try commit(preferences)
        }
    }

    func restore(interactive: Bool) throws {
        guard enabled else { return }
        let serialized = try PropertyListSerialization.propertyList(
            from: Data(contentsOf: snapshot), options: [], format: nil
        )
        guard let saved = serialized as? [String: Any], let port = saved["port"] as? Int,
              let previousByService = saved["services"] as? [String: [String: Any]] else {
            throw MacError("无法读取上次的系统代理设置。")
        }
        let applied = Self.appliedValues(port: port)
        try withPreferences(interactive: interactive) { preferences in
            let services = SCNetworkServiceCopyAll(preferences) as? [SCNetworkService] ?? []
            var changed = false
            for service in services {
                guard let identifier = SCNetworkServiceGetServiceID(service) as String?,
                      let previous = previousByService[identifier],
                      let proxy = SCNetworkServiceCopyProtocol(service, kSCNetworkProtocolTypeProxies),
                      var values = SCNetworkProtocolGetConfiguration(proxy) as? [String: Any] else { continue }
                let restored = Self.restoreValues(values, previous: previous, applied: applied)
                if NSDictionary(dictionary: values).isEqual(to: restored) { continue }
                values = restored
                guard SCNetworkProtocolSetConfiguration(proxy, values as CFDictionary) else {
                    throw MacError("无法恢复网络服务的代理设置。")
                }
                changed = true
            }
            if changed {
                try commit(preferences)
            } else if !SCPreferencesApplyChanges(preferences) {
                throw MacError("无法应用恢复后的系统代理设置。")
            }
            try FileManager.default.removeItem(at: snapshot)
        }
    }

    private static func appliedValues(port: Int) -> [String: Any] {
        var values: [String: Any] = [:]
        for group in keyGroups {
            values[group[0]] = group.count == 3 ? 1 : 0
            if group.count == 3 {
                values[group[1]] = "127.0.0.1"
                values[group[2]] = port
            }
        }
        return values
    }

    private static func restoreValues(_ current: [String: Any], previous: [String: Any],
                                      applied: [String: Any]) -> [String: Any] {
        var restored = current
        for group in keyGroups {
            let currentGroup = current.filter { group.contains($0.key) }
            let expected = applied.filter { group.contains($0.key) }
            // Preserve changes made to a proxy by another app or in System Settings.
            guard NSDictionary(dictionary: currentGroup).isEqual(to: expected) else { continue }
            for key in group {
                restored[key] = previous[key]
            }
        }
        return restored
    }

    private func withPreferences(interactive: Bool, update: (SCPreferences) throws -> Void) throws {
        if authorization == nil {
            guard AuthorizationCreate(nil, nil, [], &authorization) == errAuthorizationSuccess else {
                throw MacError("无法获取系统网络设置授权。")
            }
        }
        guard let authorization else { throw MacError("无法获取系统网络设置授权。") }
        var flags: AuthorizationFlags = [.extendRights, .preAuthorize]
        if interactive { flags.insert(.interactionAllowed) }
        let access = "system.preferences.network".withCString { name in
            var item = AuthorizationItem(name: name, valueLength: 0, value: nil, flags: 0)
            return withUnsafeMutablePointer(to: &item) { items in
                var rights = AuthorizationRights(count: 1, items: items)
                return AuthorizationCopyRights(authorization, &rights, nil, flags, nil)
            }
        }
        guard access == errAuthorizationSuccess else {
            throw MacError("系统代理需要管理员授权。")
        }
        guard let preferences = SCPreferencesCreateWithAuthorization(nil, "Lgclash" as CFString, nil, authorization),
              SCPreferencesLock(preferences, true) else { throw MacError("系统网络设置暂时不可用。") }
        defer { SCPreferencesUnlock(preferences) }
        SCPreferencesSynchronize(preferences)
        try update(preferences)
    }

    private func commit(_ preferences: SCPreferences) throws {
        guard SCPreferencesCommitChanges(preferences), SCPreferencesApplyChanges(preferences) else {
            throw MacError("无法应用系统代理设置。")
        }
    }
}
