import Foundation
import Ioscore

enum AppleProfile {
    static func normalize(_ configuration: String) throws -> String {
        var error: NSError?
        let result = IoscoreNormalize(configuration, &error)
        guard error == nil, result.utf8.count <= TunnelFiles.configurationLimit else {
            throw BridgeError("无法读取订阅内容，请检查配置格式、大小和节点")
        }
        return result
    }

    static func networkPlan(_ configuration: String) throws -> Data {
        var error: NSError?
        let result = IoscoreNetworkPlan(configuration, &error)
        if let error { throw BridgeError(error.localizedDescription) }
        return Data(result.utf8)
    }

    static func prepare(_ configuration: String, mode: TunnelMode) throws -> Data {
        var error: NSError?
        let result = IoscorePrepareConcord(configuration, mode.rawValue, &error)
        guard error == nil else { throw BridgeError("订阅或分流配置无法交给 Concord") }
        return Data(result.utf8)
    }
}
