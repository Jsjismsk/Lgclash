import Foundation
import Ioscore

enum AppleCore {
    static func normalize(_ configuration: String) throws -> String {
        var error: NSError?
        let result = IoscoreNormalize(configuration, &error)
        guard error == nil else { throw BridgeError("无法读取订阅内容，请检查配置格式和节点") }
        return result
    }

    static func networkPlan(_ configuration: String) throws -> Data {
        var error: NSError?
        let result = IoscoreNetworkPlan(configuration, &error)
        if let error { throw BridgeError(error.localizedDescription) }
        return Data(result.utf8)
    }

    static func start(_ configuration: String, home: URL, descriptor: Int32, mode: TunnelMode) throws {
        var error: NSError?
        guard IoscoreStart(configuration, home.path, Int64(descriptor), mode.rawValue, &error) else {
            throw BridgeError(error?.localizedDescription ?? "代理内核启动失败")
        }
    }

    static func stop() { IoscoreStop() }

    static func command(_ action: String, first: String = "", second: String = "") throws -> Any {
        var error: NSError?
        let result = IoscoreCommand(action, first, second, &error)
        if let error { throw BridgeError(error.localizedDescription) }
        return try JSONSerialization.jsonObject(with: Data(result.utf8), options: .fragmentsAllowed)
    }
}
