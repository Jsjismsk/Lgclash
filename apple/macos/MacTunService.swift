import Darwin
import Foundation

// Installation is the only privileged interaction. During a connection the
// signed adapter talks to launchd's per-user socket, never to an auth dialog.
enum MacTunService {
    private static let label = "com.liquidglassproxy.apple.tun"
    private static let tools = "/Library/PrivilegedHelperTools/" + label
    private static let plist = "/Library/LaunchDaemons/" + label + ".plist"
    private static let socket = "/private/var/run/" + label + ".sock"
    private static let manifest = Bundle.main.url(forResource: "TUN", withExtension: "sha256")
        .flatMap { try? String(contentsOf: $0, encoding: .utf8) }

    enum State: String { case missing, ready, repair }

    // System services can own idle utun interfaces. Only flag an active
    // interface using the benchmarking block commonly allocated to fake DNS.
    static var otherFakeIPTunnel: Bool {
        var list: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&list) == 0 else { return false }
        defer { freeifaddrs(list) }
        var item = list
        while let entry = item?.pointee {
            item = entry.ifa_next
            guard entry.ifa_flags & UInt32(IFF_UP) != 0, let address = entry.ifa_addr,
                  address.pointee.sa_family == AF_INET, String(cString: entry.ifa_name).hasPrefix("utun") else { continue }
            let ip = address.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { $0.pointee.sin_addr.s_addr }
            if UInt32(bigEndian: ip) & 0xfffe0000 == 0xc6120000 { return true } // 198.18.0.0/15
        }
        return false
    }

    static var state: State {
        let files = FileManager.default
        if !files.fileExists(atPath: plist) && !files.fileExists(atPath: tools) { return .missing }
        guard let manifest, let receipt = try? String(contentsOfFile: tools + "/receipt", encoding: .utf8),
              receipt == manifest, files.fileExists(atPath: plist),
              files.isExecutableFile(atPath: tools + "/lgclash-tun"),
              files.isExecutableFile(atPath: tools + "/lgclash-device") else { return .repair }
        var info = stat()
        guard lstat(socket, &info) == 0, info.st_mode & S_IFMT == S_IFSOCK,
              info.st_uid == getuid(), info.st_mode & 0o077 == 0 else { return .repair }
        return .ready
    }

    static func manage(remove: Bool) async throws {
        let app = Bundle.main.bundleURL
        let english = Locale.preferredLanguages.first?.hasPrefix("zh") != true
        try await Task.detached(priority: .userInitiated) {
            guard let manifest else { throw MacError("应用缺少 TUN 签名清单，请重新安装 Lgclash。") }
            let hashes = manifest.split(whereSeparator: { $0.isWhitespace }).map(String.init)
            guard hashes.count == 3, hashes.allSatisfy({ $0.count == 64 && $0.allSatisfy(\.isHexDigit) }) else {
                throw MacError("TUN 签名清单无效，请重新安装 Lgclash。")
            }
            guard try execute("/usr/bin/codesign", ["--verify", "--deep", "--strict", "--all-architectures", app.path]) else {
                throw MacError("无法验证应用签名，TUN 未启动。请重新安装 Lgclash。")
            }
            let prompt = remove
                ? (english ? "Lgclash · Uninstall TUN service" : "Lgclash · 卸载 TUN 服务")
                : (english ? "Lgclash · Install TUN service" : "Lgclash · 安装 TUN 服务")
            let arguments = ["-e", authorize, prompt, installer, remove ? "remove" : "install",
                             app.appendingPathComponent("Contents").path, String(getuid())] + hashes
            guard try execute("/usr/bin/osascript", arguments) else {
                throw MacError("TUN 服务操作已取消或失败，请检查管理员权限及后台项目设置。")
            }
            for _ in 0..<30 {
                if state == (remove ? .missing : .ready) { return }
                try await Task.sleep(for: .milliseconds(100))
            }
            throw MacError("无法连接 TUN 服务，请在设置中检查或修复服务。")
        }.value
    }

    private static func execute(_ binary: String, _ args: [String]) throws -> Bool {
        let task = Process()
        task.executableURL = URL(fileURLWithPath: binary)
        task.arguments = args
        task.environment = ["PATH": "/usr/bin:/bin:/usr/sbin:/sbin", "LANG": "en_US.UTF-8"]
        task.standardInput = FileHandle.nullDevice
        task.standardOutput = FileHandle.nullDevice
        task.standardError = FileHandle.nullDevice
        try task.run()
        task.waitUntilExit()
        return task.terminationStatus == 0
    }

    private static let authorize = """
    on run argv
        set command to "/bin/sh -c " & quoted form of (item 2 of argv) & " lgclash-service"
        repeat with n from 3 to count of argv
            set command to command & " " & quoted form of (item n of argv)
        end repeat
        do shell script command with prompt (item 1 of argv) with administrator privileges
    end run
    """

    // Always verify the staged copies in the root-owned directory. Never
    // execute a file in a writable app bundle or use a caller-supplied path
    // for the installed job, plist, launch target, or removal.
    private static let installer = #"""
    set -eu
    umask 077
    export PATH=/usr/bin:/bin:/usr/sbin:/sbin
    label=com.liquidglassproxy.apple.tun
    base=/Library/PrivilegedHelperTools
    tools="$base/$label"
    plist="/Library/LaunchDaemons/$label.plist"
    stop_job() {
        if /bin/launchctl print "system/$label" >/dev/null 2>&1; then
            /bin/launchctl bootout "system/$label"
        fi
        if [ -S "/private/var/run/$label.sock" ]; then
            /bin/rm -f "/private/var/run/$label.sock"
        fi
    }
    if [ "$1" = remove ]; then
        stop_job
        /bin/rm -f "$plist"
        if [ -d "$tools" ] && [ ! -L "$tools" ]; then
            /bin/rm -f "$tools/concord" "$tools/lgclash-device" "$tools/lgclash-tun" "$tools/receipt"
            /bin/rmdir "$tools"
        fi
        exit 0
    fi
    test "$1" = install
    test "$3" -gt 0
    test -d "$base" || /usr/bin/install -d -o root -g wheel -m 0755 "$base"
    test ! -L "$tools"
    stage=$(/usr/bin/mktemp -d "$base/.lgclash.XXXXXXXX")
    trap '/bin/rm -rf "$stage"' EXIT
    /usr/bin/install -o root -g wheel -m 0755 "$2/MacOS/lgclash-device" "$stage/lgclash-device"
    /usr/bin/install -o root -g wheel -m 0755 "$2/MacOS/lgclash-tun" "$stage/lgclash-tun"
    /usr/bin/install -o root -g wheel -m 0644 "$2/Resources/$label.plist" "$stage/service.plist"
    cd "$stage"
    printf '%s  lgclash-device\n%s  lgclash-tun\n%s  service.plist\n' "$4" "$5" "$6" | /usr/bin/shasum -a 256 --strict -c -
    /usr/bin/codesign --verify --strict --all-architectures lgclash-device
    /usr/bin/codesign --verify --strict --all-architectures lgclash-tun
    /usr/bin/plutil -replace Sockets.Tunnel.SockPathOwner -integer "$3" service.plist
    /bin/chmod 0644 service.plist
    printf '%s\n' "$4" "$5" "$6" > receipt
    /bin/chmod 0644 receipt
    stop_job
    /usr/bin/install -d -m 0755 -o root -g wheel "$tools"
    /bin/mv -f lgclash-device lgclash-tun receipt "$tools/"
    /bin/rm -f "$tools/concord"
    /bin/mv -f service.plist "$plist"
    /bin/launchctl bootstrap system "$plist"
    """#
}
