import Foundation
import Ioscore

actor ProfileImport {
    static let shared = ProfileImport()
    private var validator: ConcordCore?

    func normalize(_ source: Data, ageSecretKey: String) throws -> String {
        guard !source.isEmpty, source.count <= TunnelFiles.configurationLimit else {
            throw BridgeError("订阅内容为空或超过 4 MB")
        }
        var error: NSError?
        guard let bytes = IoscoreExpandSubscriptionBody(source, &error), error == nil else {
            throw BridgeError("订阅文件压缩格式无效或解压后超过 4 MB")
        }
        let key = ageSecretKey.trimmingCharacters(in: .whitespacesAndNewlines)
        let encrypted = bytes.starts(with: Data("-----BEGIN AGE ENCRYPTED FILE-----".utf8)) ||
                        bytes.starts(with: Data("age-encryption.org/v1".utf8))
        let core = try setupValidator()
        var document = bytes
        if encrypted {
            guard !key.isEmpty, key.utf8.count <= 1024 else { throw BridgeError("该订阅需要有效的 age 私钥") }
            document = try core.decrypt(bytes, key: key)
        }
        let utf16 = document.starts(with: [0xff, 0xfe]) || document.starts(with: [0xfe, 0xff])
        guard let text = String(data: document, encoding: utf16 ? .utf16 : .utf8) else {
            throw BridgeError("订阅内容需要采用 UTF-8 或带 BOM 的 UTF-16")
        }
        let normalized = try AppleProfile.normalize(text)
        try core.validate(AppleProfile.prepare(normalized, mode: .rule))
        return normalized
    }

    private func setupValidator() throws -> ConcordCore {
        if let validator { return validator }
        let home = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                               appropriateFor: nil, create: true)
            .appendingPathComponent("ConcordValidator", isDirectory: true)
        try TunnelFiles.prepareGeoData(home)
        let validator = try ConcordCore(home: home)
        self.validator = validator
        return validator
    }
}
