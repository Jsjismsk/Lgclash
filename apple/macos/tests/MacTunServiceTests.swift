import CryptoKit
import Darwin
import Foundation

// Run the real installer against a temporary filesystem. Only the ownership
// arguments, system paths and launchctl are substituted. No job is registered.
@main
struct MacTunServiceTests {
    private static let files = FileManager.default
    private static let label = "com.liquidglassproxy.apple.tun"

    static func main() throws {
        let root = URL(fileURLWithPath: "/private/tmp/lgclash-\(UUID().uuidString)")
        try files.createDirectory(at: root, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
        defer { try? files.removeItem(at: root) }
        let source = root.appendingPathComponent("Test user's app/Contents")
        let tools = root.appendingPathComponent("tools/\(label)")
        let plist = root.appendingPathComponent("jobs/\(label).plist")
        let socket = root.appendingPathComponent("run/\(label).sock")
        for path in ["MacOS", "Resources"] {
            try files.createDirectory(at: source.appendingPathComponent(path), withIntermediateDirectories: true)
        }
        for path in ["jobs", "tools", "run"] {
            try files.createDirectory(at: root.appendingPathComponent(path), withIntermediateDirectories: false)
        }
        let launcher = root.appendingPathComponent("launchctl")
        let mock = #"""
        #!/usr/bin/python3
        import os, pathlib, socket, sys
        root = pathlib.Path(__file__).parent
        active = root / 'active'
        sock = root / 'run/com.liquidglassproxy.apple.tun.sock'
        command = sys.argv[1]
        if command == 'print':
            sys.exit(0 if active.exists() else 113)
        if command == 'bootout':
            active.unlink()
            if sock.exists(): sock.unlink()
        elif command == 'kickstart':
            assert active.exists() and sock.exists()
            if (root / 'failed-start').exists():
                sys.exit(27)
            print(\#(getpid()))
        elif command == 'bootstrap':
            assert not active.exists()
            failure = root / 'fail-once'
            if failure.exists():
                failure.unlink()
                sys.exit(155)
            active.touch()
            s = socket.socket(socket.AF_UNIX)
            s.bind(str(sock))
            sock.chmod(0o600)
        else:
            sys.exit(1)
        """#
        try mock.write(to: launcher, atomically: true, encoding: .utf8)
        try files.setAttributes([.posixPermissions: 0o700], ofItemAtPath: launcher.path)
        func redirect(_ text: String) -> String {
            text.replacingOccurrences(of: "/Library/PrivilegedHelperTools", with: root.path + "/tools")
                .replacingOccurrences(of: "/Library/LaunchDaemons", with: root.path + "/jobs")
                .replacingOccurrences(of: "/private/var/run", with: root.path + "/run")
        }
        let install = redirect(MacTunService.installer)
            .replacingOccurrences(of: "/bin/launchctl", with: launcher.path)
            .replacingOccurrences(of: "-o root -g wheel ", with: "-g \(getgid()) ")
            .replacingOccurrences(of: "0:0:755", with: "\(getuid()):\(getgid()):755")
        precondition(!install.contains("/Library/") && !install.contains("/bin/launchctl"))
        let template = source.appendingPathComponent("Resources/\(label).plist")
        let original = try String(contentsOfFile: CommandLine.arguments[1], encoding: .utf8)
        try redirect(original).write(to: template, atomically: true, encoding: .utf8)
        let attr = "com.apple.quarantine", marker = "0181;00000000;Fixture;"
        precondition(setxattr(template.path, attr, marker, marker.utf8.count, 0, 0) == 0)
        let device = source.appendingPathComponent("MacOS/lgclash-device")
        let service = source.appendingPathComponent("MacOS/lgclash-tun")
        for file in [device, service] {
            try files.copyItem(at: URL(fileURLWithPath: "/usr/bin/true"), to: file)
        }
        let hashes = try [device, service, template].map {
            SHA256.hash(data: try Data(contentsOf: $0)).map { String(format: "%02x", $0) }.joined()
        }
        func run(_ action: String = "install", failure: String? = nil, invalid: Bool = false) throws {
            let proc = Process()
            let errors = Pipe()
            proc.executableURL = URL(fileURLWithPath: "/bin/sh")
            var expected = hashes
            if invalid { expected[0] = String(repeating: "0", count: 64) }
            proc.arguments = ["-c", install, "lgclash-service", action, source.path, String(getuid())] + expected
            proc.standardOutput = FileHandle.nullDevice
            proc.standardError = errors
            try proc.run()
            let text = String(decoding: errors.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
            proc.waitUntilExit()
            if let failure {
                precondition(proc.terminationStatus != 0 && text.contains("lgclash-error:" + failure), text)
            } else {
                precondition(proc.terminationStatus == 0, text)
            }
        }

        let receipt = tools.appendingPathComponent("receipt")
        let active = root.appendingPathComponent("active")
        let fail = root.appendingPathComponent("fail-once")
        try Data().write(to: fail)
        try run(failure: "load-155")
        precondition(!files.fileExists(atPath: tools.path) && !files.fileExists(atPath: plist.path))
        try run()
        precondition(getxattr(template.path, attr, nil, 0, 0, 0) > 0)
        precondition(getxattr(plist.path, attr, nil, 0, 0, 0) == -1 && errno == ENOATTR)
        let config = try PropertyListSerialization.propertyList(from: Data(contentsOf: plist), format: nil) as! [String: Any]
        let sockets = config["Sockets"] as! [String: [String: Any]]
        precondition(sockets["Tunnel"]?["SockPathOwner"] as? Int == Int(getuid()))
        let expected = hashes.joined(separator: "\n") + "\n"
        let installed = try String(contentsOf: receipt, encoding: .utf8)
        precondition(installed == expected)
        try "previous".write(to: receipt, atomically: false, encoding: .utf8)
        try run(failure: "verify", invalid: true)
        precondition(files.fileExists(atPath: active.path) && files.fileExists(atPath: socket.path))
        try Data().write(to: fail)
        try run(failure: "load-155")
        let restored = try String(contentsOf: receipt, encoding: .utf8)
        precondition(restored == "previous" && files.fileExists(atPath: active.path) && files.fileExists(atPath: socket.path))
        let failedStart = root.appendingPathComponent("failed-start")
        try Data().write(to: failedStart)
        try run(failure: "load-27")
        try files.removeItem(at: failedStart)
        let afterStartFailure = try String(contentsOf: receipt, encoding: .utf8)
        precondition(afterStartFailure == "previous" && files.fileExists(atPath: active.path))

        // Reproduce a failed 0.9.0 upgrade: files exist but no job was registered.
        try files.removeItem(at: active)
        try files.removeItem(at: socket)
        precondition(setxattr(plist.path, attr, marker, marker.utf8.count, 0, 0) == 0)
        try run()
        let repaired = try String(contentsOf: receipt, encoding: .utf8)
        precondition(repaired == expected && files.fileExists(atPath: active.path) && files.fileExists(atPath: socket.path))
        precondition(getxattr(plist.path, attr, nil, 0, 0, 0) == -1 && errno == ENOATTR)
        try run("remove")
        precondition(!files.fileExists(atPath: tools.path) && !files.fileExists(atPath: plist.path))
        precondition(!files.fileExists(atPath: active.path) && !files.fileExists(atPath: socket.path))
        precondition(MacTunService.installationError("cancelled").message != MacTunService.installationError("denied").message)
        precondition(MacTunService.installationError("load-155").message.contains("155"))
        precondition(MacTunService.installationError("load-5").message.contains("launchd 错误 5"))
        print("TUN installation, per-user configuration, rollback and removal tests passed")
    }
}
