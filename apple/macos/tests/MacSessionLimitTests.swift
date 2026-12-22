import Darwin
import Foundation

// A real proxy process over loopback only. Never enables the system proxy,
// asks for TUN authorization, or changes the user's profile library.
@main
struct MacSessionLimitTests {
    static func socketPairEndpoint(_ port: UInt16 = 0) throws -> (Int32, UInt16) {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        guard fd >= 0 else { throw MacError("socket") }
        var delay = timeval(tv_sec: 6, tv_usec: 0)
        let len = socklen_t(MemoryLayout<timeval>.size)
        setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &delay, len)
        setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &delay, len)
        var yes: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &yes, socklen_t(MemoryLayout<Int32>.size))
        var endpoint = sockaddr_in()
        endpoint.sin_family = sa_family_t(AF_INET)
        endpoint.sin_addr.s_addr = inet_addr("127.0.0.1")
        endpoint.sin_port = port.bigEndian
        var length = socklen_t(MemoryLayout<sockaddr_in>.size)
        let ok = withUnsafeMutablePointer(to: &endpoint) { p in
            p.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                if port != 0 { return connect(fd, $0, length) == 0 }
                return bind(fd, $0, length) == 0 && listen(fd, 1) == 0 && getsockname(fd, $0, &length) == 0
            }
        }
        guard ok else { close(fd); throw MacError("loopback") }
        return (fd, UInt16(bigEndian: endpoint.sin_port))
    }

    static func sendSample(proxy: UInt16) throws {
        let (server, port) = try socketPairEndpoint()
        defer { close(server) }
        let (client, _) = try socketPairEndpoint(proxy)
        defer { close(client) }
        let host = "127.0.0.1:\(port)"
        let request = "CONNECT \(host) HTTP/1.1\r\nHost: \(host)\r\n\r\nsample"
        guard request.withCString({ Darwin.write(client, $0, request.utf8.count) }) == request.utf8.count else {
            throw MacError("request")
        }
        let sender = accept(server, nil, nil)
        guard sender >= 0 else { throw MacError("no connection") }
        defer { close(sender) }
        var yes: Int32 = 1
        setsockopt(sender, SOL_SOCKET, SO_NOSIGPIPE, &yes, socklen_t(MemoryLayout<Int32>.size))
        let message = [UInt8](repeating: 1, count: 16 * 1024)
        var buffer = [UInt8](repeating: 0, count: 16 * 1024)
        var transferred = 0
        for _ in 0..<72 {
            let n = message.withUnsafeBytes { Darwin.write(sender, $0.baseAddress, $0.count) }
            guard n > 0 else { throw MacError("send") }
            var remaining = n
            while remaining > 0 {
                let count = buffer.withUnsafeMutableBytes { Darwin.read(client, $0.baseAddress, remaining) }
                guard count > 0 else { throw MacError("receive") }
                remaining -= count
                transferred += count
            }
        }
        precondition(transferred >= 1 << 20)
    }

    @MainActor static func main() async throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let storage = try PrivateStorage(directory: directory)
        let runtime = MacProxyRuntime(storage: storage)
        let config = """
        proxies: [{name: A, type: socks5, server: 127.0.0.1, port: 1}]
        rules: ['MATCH,DIRECT']
        """
        let (reserved, port) = try socketPairEndpoint()
        close(reserved)
        let args: [String: Any] = ["config": config, "mixedPort": Int(port), "systemProxy": false, "tun": false]
        _ = try await runtime.start(args)
        let document = try await runtime.runtimeProfile()
        let text = document["yaml"] as! String
        precondition(text.contains("mixed-port: " + String(port)))
        precondition(text.contains("allow-lan: false") && text.contains("mode: rule"))
        precondition(!text.contains("external-controller") && !text.contains("secret:"))
        _ = try await runtime.setMode("direct")
        let changed = try await runtime.runtimeProfile()
        precondition((changed["yaml"] as? String)?.contains("mode: direct") == true)
        precondition(changed["startedAt"] as? Double == document["startedAt"] as? Double)
        _ = try await runtime.setMode("rule")
        let initial = try await runtime.sessionLimits(["operation": "read"]) as! [String: Any]
        let id = initial["session"] as! String
        precondition(initial["active"] as? Bool == false)
        _ = try await runtime.sessionLimits(["operation":"arm", "session":id, "minutes":1])
        let extended = try await runtime.sessionLimits(["operation":"extend","session":id,"minutes":15]) as! [String: Any]
        precondition((extended["remaining"] as? Int ?? 0) > 900000)
        _ = try await runtime.sessionLimits(["operation":"cancel","session":id])
        _ = try await runtime.sessionLimits(["operation":"arm","session":id,"miB":1])
        try await Task.detached { try sendSample(proxy: port) }.value
        for _ in 0..<60 {
            if runtime.status["stoppedBy"] as? String == "volume" { break }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        precondition(runtime.status["running"] as? Bool == false)
        precondition(runtime.status["stoppedBy"] as? String == "volume")
        _ = try await runtime.start(args)
        let current = try await runtime.sessionLimits(["operation":"read"]) as! [String: Any]
        precondition(current["active"] as? Bool == false && current["session"] as? String != id)
        _ = try await runtime.stop(interactive: false)
        let stale = try? await runtime.runtimeProfile()
        precondition(stale == nil)
        print("macOS live configuration and disconnect isolation passed")
        print("Mac session plan: timer extension, cancellation, 1 MiB auto disconnect and clean restart passed")
    }
}
