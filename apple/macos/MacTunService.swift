import Darwin
import Foundation
import ServiceManagement

// Installation is the only privileged interaction. During a connection the
// signed adapter talks to launchd's per-user socket, never to an auth dialog.
enum MacTunService {
    private static let label = "com.liquidglassproxy.apple.tun"
    private static let tools = "/Library/PrivilegedHelperTools/" + label
    private static let plist = "/Library/LaunchDaemons/" + label + ".plist"
    private static let socket = "/private/var/run/" + label + ".sock"
    private static let manifest = Bundle.main.url(forResource: "TUN", withExtension: "sha256")
        .flatMap { try? String(contentsOf: $0, encoding: .utf8) }

    enum State: String { case missing, ready, repair, approval }

    static let approvalError = MacError("请在系统设置的登录项与扩展中允许 Lgclash 在后台运行。")

    private static var needsApproval: Bool {
        SMAppService.statusForLegacyPlist(at: URL(fileURLWithPath: plist)) == .requiresApproval
    }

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
        if needsApproval { return .approval }
        guard let manifest, let receipt = try? String(contentsOfFile: tools + "/receipt", encoding: .utf8),
              receipt == manifest, files.fileExists(atPath: plist),
              files.isExecutableFile(atPath: tools + "/lgclash-tun"),
              files.isExecutableFile(atPath: tools + "/lgclash-device") else { return .repair }
        var info = stat()
        guard lstat(socket, &info) == 0, info.st_mode & S_IFMT == S_IFSOCK,
              info.st_uid == getuid(), info.st_mode & 0o777 == 0o600 else { return .repair }
        return .ready
    }

    static func manage(remove: Bool) async throws {
        let app = Bundle.main.bundleURL
        let english = Locale.preferredLanguages.first?.hasPrefix("zh") != true
        try await Task.detached(priority: .userInitiated) {
            if !remove && needsApproval { throw approvalError }
            guard let manifest else { throw MacError("应用缺少 TUN 签名清单，请重新安装 Lgclash。") }
            let hashes = manifest.split(whereSeparator: { $0.isWhitespace }).map(String.init)
            guard hashes.count == 3, hashes.allSatisfy({ $0.count == 64 && $0.allSatisfy(\.isHexDigit) }) else {
                throw MacError("TUN 签名清单无效，请重新安装 Lgclash。")
            }
            guard try execute("/usr/bin/codesign", ["--verify", "--deep", "--strict", "--all-architectures", app.path]).success else {
                throw MacError("无法验证应用签名，TUN 未启动。请重新安装 Lgclash。")
            }
            let prompt = remove
                ? (english ? "Lgclash · Uninstall TUN service" : "Lgclash · 卸载 TUN 服务")
                : (english ? "Lgclash · Install TUN service" : "Lgclash · 安装 TUN 服务")
            let arguments = ["-e", authorize, prompt, installer, remove ? "remove" : "install",
                             app.appendingPathComponent("Contents").path, String(getuid())] + hashes
            let result = try execute("/usr/bin/osascript", arguments)
            if !result.success || result.output != "ok" {
                if !remove && needsApproval { throw approvalError }
                throw installationError(result.output)
            }
            for _ in 0..<30 {
                let current = state
                if current == (remove ? .missing : .ready) { return }
                if !remove && current == .approval { throw approvalError }
                try await Task.sleep(for: .milliseconds(100))
            }
            throw MacError("TUN 服务未能就绪，请在设置中重试修复。")
        }.value
    }

    // Only bounded, known diagnostic codes cross the privileged boundary.
    static func installationError(_ result: String) -> MacError {
        switch result {
        case "cancelled": return MacError("已取消 TUN 服务授权。")
        case "denied": return MacError("未获得安装或移除 TUN 服务的管理员权限。")
        case "verify": return MacError("TUN 服务文件校验失败，请重新安装 Lgclash。")
        case "files": return MacError("无法写入 TUN 服务文件，请检查磁盘空间。")
        case "stop": return MacError("无法停止原有 TUN 服务，请稍后重试。")
        case "restore": return MacError("TUN 服务恢复失败，请在设置中重新安装服务。")
        case "load-155": return MacError("macOS 拒绝加载 TUN 服务（155）。请使用已验证的安装包重新安装。")
        default:
            if result.hasPrefix("load-"), let code = UInt32(result.dropFirst(5)) {
                return MacError("无法加载 TUN 服务（launchd 错误 \(code)）。")
            }
            return MacError("TUN 服务未能就绪，请在设置中重试修复。")
        }
    }

    private static func execute(_ binary: String, _ args: [String]) throws -> (success: Bool, output: String) {
        let task = Process()
        let output = Pipe()
        task.executableURL = URL(fileURLWithPath: binary)
        task.arguments = args
        task.environment = ["PATH": "/usr/bin:/bin:/usr/sbin:/sbin", "LANG": "en_US.UTF-8"]
        task.standardInput = FileHandle.nullDevice
        task.standardOutput = output
        task.standardError = FileHandle.nullDevice
        try task.run()
        let data = try output.fileHandleForReading.readToEnd() ?? Data()
        task.waitUntilExit()
        return (task.terminationStatus == 0, String(decoding: data.prefix(64), as: UTF8.self)
            .trimmingCharacters(in: .whitespacesAndNewlines))
    }

    static let authorize = """
    on run argv
        set command to "/bin/sh -c " & quoted form of (item 2 of argv) & " lgclash-service"
        repeat with n from 3 to count of argv
            set command to command & " " & quoted form of (item n of argv)
        end repeat
        try
            do shell script command with prompt (item 1 of argv) with administrator privileges
            return "ok"
        on error errText number errCode
            if errCode is -128 then return "cancelled"
            repeat with msg in paragraphs of errText
                if msg starts with "lgclash-error:" then return text 15 thru -1 of msg
            end repeat
            return "denied"
        end try
    end run
    """

    // No destinations, launch targets or shell commands come from the web view.
    // Stage under a root-owned directory and verify the copies before switching.
    static let installer = #"""
    set -eu
    umask 077
    export PATH=/usr/bin:/bin:/usr/sbin:/sbin
    label=com.liquidglassproxy.apple.tun
    base=/Library/PrivilegedHelperTools
    tools="$base/$label"
    plist="/Library/LaunchDaemons/$label.plist"
    socket="/private/var/run/$label.sock"
    job="system/$label"
    stage=
    reason=files
    switched=0
    loaded=0
    had_tools=0

    registered() { /bin/launchctl print "$job" >/dev/null 2>&1; }
    stop_job() {
        if registered; then
            /bin/launchctl bootout "$job" || return 1
            count=0
            while registered; do
                count=$((count + 1))
                [ "$count" -lt 50 ] || return 1
                /bin/sleep 0.1
            done
        fi
        if [ -S "$socket" ]; then /bin/rm -f "$socket" || return 1; fi
    }
    backup() {
        test ! -L "$1"
        if [ -e "$1" ]; then
            test -f "$1"
            /bin/ln "$1" "$stage/$2"
        fi
    }
    restore() {
        /bin/rm -f "$1" || return 1
        if [ -f "$stage/$2" ]; then /bin/mv "$stage/$2" "$1" || return 1; fi
    }
    rollback() {
        stop_job || return 1
        restore "$plist" old.plist || return 1
        for file in lgclash-tun lgclash-device receipt; do
            restore "$tools/$file" "old.$file" || return 1
        done
        if [ "$had_tools" = 0 ]; then /bin/rmdir "$tools" || return 1; fi
        if [ "$loaded" = 1 ]; then /bin/launchctl bootstrap system "$plist" || return 1; fi
    }
    finish() {
        code=$?
        trap - EXIT
        set +e
        if [ "$code" != 0 ]; then
            if [ "$switched" = 1 ] && ! rollback; then reason=restore; fi
            printf 'lgclash-error:%s\n' "$reason" >&2
        fi
        if [ -n "$stage" ] && [ "$reason" != restore ]; then /bin/rm -rf "$stage"; fi
        exit "$code"
    }
    trap finish EXIT
    test ! -L "$base"
    test ! -L "$tools"
    test ! -L "$plist"
    if [ -d "$tools" ]; then
        test "$(/usr/bin/stat -f '%u:%g:%Lp' "$tools")" = 0:0:755
        had_tools=1
    fi
    if [ "$1" = remove ]; then
        reason=stop
        stop_job
        reason=files
        /bin/rm -f "$plist"
        if [ "$had_tools" = 1 ]; then
            /bin/rm -f "$tools/concord" "$tools/lgclash-device" "$tools/lgclash-tun" "$tools/receipt"
            /bin/rmdir "$tools"
        fi
        exit 0
    fi
    test "$1" = install
    test "$3" -gt 0
    test -d "$base" || /usr/bin/install -d -o root -g wheel -m 0755 "$base"
    stage=$(/usr/bin/mktemp -d "$base/.lgclash.XXXXXXXX")
    cd "$stage"
    /usr/bin/install -o root -g wheel -m 0755 "$2/MacOS/lgclash-device" lgclash-device
    /usr/bin/install -o root -g wheel -m 0755 "$2/MacOS/lgclash-tun" lgclash-tun
    /usr/bin/install -o root -g wheel -m 0644 "$2/Resources/$label.plist" template.plist
    reason=verify
    printf '%s  lgclash-device\n%s  lgclash-tun\n%s  template.plist\n' "$4" "$5" "$6" | /usr/bin/shasum -a 256 --strict -c -
    /usr/bin/codesign --verify --strict --all-architectures lgclash-device
    /usr/bin/codesign --verify --strict --all-architectures lgclash-tun

    # A launchd job is a local, per-user configuration. Generate a fresh
    # plist from the verified template instead of editing a downloaded file.
    /usr/bin/plutil -replace Sockets.Tunnel.SockPathOwner -integer "$3" -o service.plist template.plist
    /usr/bin/plutil -lint service.plist
    test "$(/usr/bin/plutil -extract Label raw service.plist)" = "$label"
    test "$(/usr/bin/plutil -extract ProgramArguments.0 raw service.plist)" = "$tools/lgclash-tun"
    test "$(/usr/bin/plutil -extract Sockets.Tunnel.SockPathName raw service.plist)" = "$socket"
    test "$(/usr/bin/plutil -extract Sockets.Tunnel.SockPathOwner raw service.plist)" = "$3"
    if /usr/bin/xattr -p com.apple.quarantine service.plist >/dev/null 2>&1; then
        reason=load-155
        exit 1
    fi
    reason=files
    printf '%s\n' "$4" "$5" "$6" > receipt
    /bin/chmod 0644 service.plist receipt
    backup "$plist" old.plist
    for file in lgclash-tun lgclash-device receipt; do backup "$tools/$file" "old.$file"; done
    if registered; then loaded=1; fi
    reason=stop
    stop_job
    switched=1
    reason=files
    /usr/bin/install -d -m 0755 -o root -g wheel "$tools"
    /bin/mv -f lgclash-device lgclash-tun "$tools/"
    /bin/mv -f service.plist "$plist"
    /bin/launchctl bootstrap system "$plist" || { reason="load-$?"; exit 1; }
    reason=ready
    count=0
    until [ -S "$socket" ] && [ "$(/usr/bin/stat -f '%u:%Lp' "$socket")" = "$3:600" ] && registered; do
        count=$((count + 1))
        [ "$count" -lt 30 ] || exit 1
        /bin/sleep 0.1
    done
    # The socket belongs to launchd. Confirm the listener itself can start
    # before committing. No device or network route is requested here.
    pid=$(/bin/launchctl kickstart -p "$job") || { reason="load-$?"; exit 1; }
    case "$pid" in ''|*[!0-9]*) exit 1 ;; esac
    /bin/sleep 0.25
    /bin/kill -0 "$pid"
    reason=files
    /bin/mv -f receipt "$tools/receipt"
    /bin/rm -f "$tools/concord"
    switched=0
    """#
}
