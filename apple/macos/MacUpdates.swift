import AppKit
import CoreServices
import CryptoKit
import Darwin
import Foundation

private let repository = "https://github.com/Jsjismsk/Lgclash"
private let releases = "https://api.github.com/repos/Jsjismsk/Lgclash/releases"
private let metadataError = MacError("GitHub 更新信息无效。")
private let networkError = MacError("无法访问 GitHub 更新，请检查网络后重试。")
private let integrityError = MacError("安装包完整性校验失败，请重新下载。")
private let storageError = MacError("无法保存更新，请检查存储空间。")

private struct ReleaseVersion: Comparable, CustomStringConvertible {
    let major: Int
    let minor: Int
    let patch: Int

    init?(_ raw: String) {
        let fields = raw.split(separator: ".", omittingEmptySubsequences: false)
        guard fields.count == 3, fields.allSatisfy({ $0.utf8.count <= 9 }),
              let major = Int(fields[0]), let minor = Int(fields[1]), let patch = Int(fields[2]),
              min(major, minor, patch) >= 0, "\(major).\(minor).\(patch)" == raw else { return nil }
        self.major = major
        self.minor = minor
        self.patch = patch
    }

    var description: String { "\(major).\(minor).\(patch)" }
    var tag: String { "v\(self)" }
    var filename: String { "Lgclash-\(self)-macOS-universal.dmg" }

    static func < (lhs: Self, rhs: Self) -> Bool {
        (lhs.major, lhs.minor, lhs.patch) < (rhs.major, rhs.minor, rhs.patch)
    }
}

private struct Release: Decodable {
    struct Asset: Decodable {
        let name: String
        let state: String?
        let size: Int?
        let digest: String?
        let browser_download_url: String?
    }

    let tag_name: String
    let draft: Bool
    let prerelease: Bool
    let assets: [Asset]?

    var version: ReleaseVersion? {
        guard !draft, !prerelease, tag_name.hasPrefix("v") else { return nil }
        // Older Android-only releases and the retired macos-v channel are
        // outside the unified update stream.
        guard assets?.contains(where: { $0.name.hasSuffix(".dmg") }) == true else { return nil }
        return ReleaseVersion(String(tag_name.dropFirst()))
    }
}

private struct Installer {
    let version: ReleaseVersion
    let url: URL
    let size: Int
    let digest: String

    init(version: ReleaseVersion, release: Release) throws {
        let expected = "\(repository)/releases/download/\(version.tag)/\(version.filename)"
        let matches = release.assets?.filter { $0.name == version.filename } ?? []
        guard matches.count == 1, let asset = matches.first, asset.state == "uploaded",
              asset.browser_download_url == expected, let url = URL(string: expected),
              let size = asset.size, (1...256 * 1024 * 1024).contains(size),
              let reported = asset.digest, reported.hasPrefix("sha256:"), reported.utf8.count == 71,
              reported.dropFirst(7).utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }) else {
            throw MacError("发布页没有可验证的 macOS 通用安装包。")
        }
        self.version = version
        self.url = url
        self.size = size
        self.digest = String(reported.dropFirst(7))
    }

    func verifies(_ file: URL) -> Bool {
        let fd = open(file.path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC)
        guard fd >= 0 else { return false }
        let input = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        defer { try? input.close() }
        var info = stat()
        guard fstat(fd, &info) == 0, info.st_mode & S_IFMT == S_IFREG,
              info.st_uid == getuid(), info.st_nlink == 1, info.st_size == size else { return false }
        var sha = SHA256()
        var total = 0
        do {
            while let data = try input.read(upToCount: 1024 * 1024), !data.isEmpty {
                total += data.count
                guard total <= size else { return false }
                sha.update(data: data)
            }
        } catch { return false }
        return total == size && sha.finalize().map { String(format: "%02x", $0) }.joined() == digest
    }
}

actor MacUpdates {
    private let current: ReleaseVersion?
    private let directory: URL
    private let protocolClasses: [AnyClass]?
    private let openImage: @MainActor (URL) async throws -> Void
    private var busy = false
    // Trust only GitHub metadata obtained in this session, never a digest or path from the UI or cache.
    private var checked: Installer?

    init(currentVersion: String = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "",
         directory: URL = URL.cachesDirectory.appendingPathComponent("com.liquidglassproxy.apple.macos.updates", isDirectory: true),
         protocolClasses: [AnyClass]? = nil,
         openImage: @escaping @MainActor (URL) async throws -> Void = { file in
             _ = try await NSWorkspace.shared.open(file, configuration: NSWorkspace.OpenConfiguration())
         }) {
        current = ReleaseVersion(currentVersion)
        self.directory = directory
        self.protocolClasses = protocolClasses
        self.openImage = openImage
    }

    func checkUpdate() async throws -> [String: Any] {
        try await query(download: nil)
    }

    func downloadUpdate(_ version: String) async throws -> [String: Any] {
        try await query(download: requireUpgrade(version))
    }

    func openUpdate(_ version: String) async throws -> [String: Any] {
        let requested = try requireUpgrade(version)
        try begin()
        defer { busy = false }
        guard let installer = checked, installer.version == requested else {
            throw MacError("发布版本已变化，请重新检查更新。")
        }
        let file = directory.appendingPathComponent(requested.filename)
        guard FileManager.default.fileExists(atPath: file.path) else {
            throw MacError("安装包缓存已清理，请重新下载。")
        }
        guard installer.verifies(file) else { throw integrityError }
        do { try await openImage(file) }
        catch { throw MacError("无法打开安装包，请重新下载。") }
        return ["launched": true]
    }

    private func begin() throws {
        guard !busy else { throw MacError("更新请求正在进行，请稍候。") }
        busy = true
    }

    private func requireUpgrade(_ raw: String) throws -> ReleaseVersion {
        guard let current, let version = ReleaseVersion(raw) else { throw MacError("更新版本号无效。") }
        guard version > current else { throw MacError("已安装此版本或更新的版本。") }
        return version
    }

    private func query(download: ReleaseVersion?) async throws -> [String: Any] {
        try begin()
        defer { busy = false }
        guard let current else { throw MacError("更新版本号无效。") }
        let release = try await latestRelease()
        checked = nil
        if let download, release?.version != download {
            throw MacError("发布版本已变化，请重新检查更新。")
        }
        var result: [String: Any] = ["currentVersion": current.description, "latestVersion": current.description,
                                     "available": false, "ready": false]
        guard let release, let version = release.version else { return result }
        result["releaseUrl"] = "\(repository)/releases/tag/\(version.tag)"
        result["latestVersion"] = version.description
        guard version > current else { return result }

        let installer = try Installer(version: version, release: release)
        checked = installer
        let file = directory.appendingPathComponent(version.filename)
        var ready = installer.verifies(file)
        if !ready, download != nil {
            try await downloadImage(installer, to: file)
            ready = true
        }
        result["available"] = true
        result["assetSize"] = installer.size
        result["ready"] = ready
        return result
    }

    private func latestRelease() async throws -> Release? {
        var best: Release?
        for page in 1...10 {
            // Construct each page locally. Never follow an arbitrary URL from a Link header.
            let endpoint = URL(string: "\(releases)?per_page=100&page=\(page)")!
            let response = try await UpdateTransfer.fetch(endpoint, limit: 4 * 1024 * 1024, protocolClasses: protocolClasses)
            guard let batch = try? JSONDecoder().decode([Release].self, from: response.data) else { throw metadataError }
            for release in batch {
                guard let version = release.version else { continue }
                if let previous = best?.version, previous >= version { continue }
                best = release
            }
            if !response.hasNext { return best }
        }
        throw metadataError
    }

    private func downloadImage(_ installer: Installer, to file: URL) async throws {
        let files = FileManager.default
        do {
            try files.createDirectory(at: directory, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
            var info = stat()
            guard lstat(directory.path, &info) == 0, info.st_mode & S_IFMT == S_IFDIR,
                  info.st_uid == getuid(), info.st_mode & 0o077 == 0 else { throw storageError }
            // A forced quit can interrupt the deferred cleanup. Keep recent
            // transfers in case another instance is still downloading.
            for name in (try? files.contentsOfDirectory(atPath: directory.path)) ?? [] where name.hasSuffix(".part") {
                let path = directory.appendingPathComponent(name).path
                if UUID(uuidString: String(name.dropLast(5))) != nil,
                   lstat(path, &info) == 0, info.st_mode & S_IFMT == S_IFREG,
                   time(nil) - info.st_mtimespec.tv_sec > 3600 { _ = unlink(path) }
            }
            let part = directory.appendingPathComponent(UUID().uuidString + ".part")
            let fd = open(part.path, O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC, 0o600)
            guard fd >= 0 else { throw storageError }
            let output = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
            defer { try? output.close(); _ = unlink(part.path) }
            _ = try await UpdateTransfer.fetch(installer.url, limit: installer.size, output: output, protocolClasses: protocolClasses)
            try output.synchronize()
            try output.close()
            guard installer.verifies(part) else { throw integrityError }

            // Preserve Gatekeeper's normal web download checks when the user opens the image.
            let quarantine: [String: Any] = [kLSQuarantineTypeKey as String: kLSQuarantineTypeWebDownload,
                                             kLSQuarantineDataURLKey as String: installer.url]
            try (part as NSURL).setResourceValue(quarantine, forKey: .quarantinePropertiesKey)
            guard rename(part.path, file.path) == 0 else { throw storageError }
            for old in (try? files.contentsOfDirectory(atPath: directory.path)) ?? [] where old != file.lastPathComponent {
                let raw = String(old.dropFirst("Lgclash-".count).dropLast("-macOS-universal.dmg".count))
                if ReleaseVersion(raw)?.filename == old { _ = unlink(directory.appendingPathComponent(old).path) }
            }
        } catch let error as MacError { throw error }
        catch { throw storageError }
    }
}

// One session per request. URLSession serializes all callbacks on its delegate queue.
// Keep bounded JSON in memory and stream the installer directly to its private staging file.
private final class UpdateTransfer: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    struct Response {
        var data = Data()
        var hasNext = false
    }

    private let limit: Int
    private let output: FileHandle?
    private let completion: CheckedContinuation<Response, Error>
    private var response = Response()
    private var count = 0
    private var redirects = 0
    private var failure: MacError?

    private init(limit: Int, output: FileHandle?, completion: CheckedContinuation<Response, Error>) {
        self.limit = limit
        self.output = output
        self.completion = completion
    }

    static func fetch(_ url: URL, limit: Int, output: FileHandle? = nil, protocolClasses: [AnyClass]?) async throws -> Response {
        try await withCheckedThrowingContinuation { completion in
            let config = URLSessionConfiguration.ephemeral
            config.timeoutIntervalForRequest = 20
            config.timeoutIntervalForResource = output == nil ? 45 : 480
            config.httpShouldSetCookies = false
            config.urlCredentialStorage = nil
            if let protocolClasses { config.protocolClasses = protocolClasses }
            let delegate = UpdateTransfer(limit: limit, output: output, completion: completion)
            let session = URLSession(configuration: config, delegate: delegate, delegateQueue: nil)
            var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData)
            request.setValue("Lgclash macOS Updater", forHTTPHeaderField: "User-Agent")
            request.setValue(output == nil ? "application/vnd.github+json" : "application/octet-stream", forHTTPHeaderField: "Accept")
            request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
            session.dataTask(with: request).resume()
            session.finishTasksAndInvalidate()
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        redirects += 1
        let trusted = ["release-assets.githubusercontent.com", "objects.githubusercontent.com"]
        guard output != nil, redirects <= 4, let url = request.url, url.scheme == "https",
              url.user == nil, url.password == nil, url.port ?? 443 == 443, trusted.contains(url.host ?? "") else {
            failure = networkError
            task.cancel()
            completionHandler(nil)
            return
        }
        completionHandler(request)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive reply: URLResponse,
                    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        guard let http = reply as? HTTPURLResponse else { completionHandler(.cancel); return }
        if http.statusCode == 429 || (http.statusCode == 403 && http.value(forHTTPHeaderField: "X-RateLimit-Remaining") == "0") {
            failure = MacError("检查更新过于频繁，请稍后重试。")
        } else if http.statusCode != 200 {
            failure = networkError
        } else if reply.expectedContentLength > limit || (output != nil && reply.expectedContentLength >= 0 && reply.expectedContentLength != limit) {
            failure = output == nil ? metadataError : integrityError
        }
        response.hasNext = http.value(forHTTPHeaderField: "Link")?.contains("rel=\"next\"") == true
        completionHandler(failure == nil ? .allow : .cancel)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard failure == nil else { return }
        count += data.count
        if count > limit {
            failure = output == nil ? metadataError : integrityError
            dataTask.cancel()
        } else if let output {
            do { try output.write(contentsOf: data) }
            catch { failure = storageError; dataTask.cancel() }
        } else {
            response.data.append(data)
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        if let failure { completion.resume(throwing: failure) }
        else if error != nil { completion.resume(throwing: networkError) }
        else { completion.resume(returning: response) }
    }
}
