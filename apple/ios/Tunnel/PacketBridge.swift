import Darwin
import Foundation
import NetworkExtension

/// A datagram pair keeps IP packet boundaries and carries the four-byte Darwin
/// family header used by sing-tun. The public NEPacketTunnelFlow stays in Swift.
final class PacketBridge {
    private let flow: NEPacketTunnelFlow
    private let queue: DispatchQueue
    private let descriptor: Int32
    private let ipv6: Bool
    private var activated = false
    private var peer: Int32
    private var source: DispatchSourceRead?
    private var active = false
    private var buffer = [UInt8](repeating: 0, count: 65_539)

    var coreDescriptor: Int32 { peer }

    init(flow: NEPacketTunnelFlow, queue: DispatchQueue, ipv6: Bool) throws {
        var sockets: [Int32] = [-1, -1]
        guard socketpair(AF_UNIX, SOCK_DGRAM, 0, &sockets) == 0 else {
            throw BridgeError("无法创建 VPN 数据通道")
        }
        for socket in sockets {
            guard fcntl(socket, F_SETFL, O_NONBLOCK) == 0,
                  fcntl(socket, F_SETFD, FD_CLOEXEC) == 0 else {
                for openSocket in sockets { Darwin.close(openSocket) }
                throw BridgeError("无法设置 VPN 数据通道")
            }
            var capacity: Int32 = 256 * 1024
            _ = setsockopt(socket, SOL_SOCKET, SO_SNDBUF, &capacity, socklen_t(MemoryLayout<Int32>.size))
            _ = setsockopt(socket, SOL_SOCKET, SO_RCVBUF, &capacity, socklen_t(MemoryLayout<Int32>.size))
            var noSignal: Int32 = 1
            _ = setsockopt(socket, SOL_SOCKET, SO_NOSIGPIPE, &noSignal, socklen_t(MemoryLayout<Int32>.size))
        }
        self.flow = flow
        self.ipv6 = ipv6
        self.queue = queue
        descriptor = sockets[0]
        peer = sockets[1]
    }

    func start() {
        closeBorrowedDescriptor()
        active = true
        activated = true
        let source = DispatchSource.makeReadSource(fileDescriptor: descriptor, queue: queue)
        source.setCancelHandler { [descriptor] in Darwin.close(descriptor) }
        source.setEventHandler { [weak self] in self?.deliverToSystem() }
        self.source = source
        source.activate()
        readFromSystem()
    }

    func stop() {
        active = false
        source?.cancel()
        source = nil
    }

    deinit {
        closeBorrowedDescriptor()
        if activated { source?.cancel() } else { Darwin.close(descriptor) }
    }

    private func closeBorrowedDescriptor() {
        guard peer >= 0 else { return }
        Darwin.close(peer)
        peer = -1
    }

    private func readFromSystem() {
        flow.readPackets { [weak self] packets, families in
            guard let self else { return }
            self.queue.async { [weak self] in
                guard let self, self.active else { return }
                for (packet, family) in zip(packets, families) {
                    self.sendToCore(packet, family: family.uint32Value)
                }
                self.readFromSystem()
            }
        }
    }

    private func sendToCore(_ packet: Data, family: UInt32) {
        guard family == UInt32(AF_INET) || (ipv6 && family == UInt32(AF_INET6)), !packet.isEmpty else { return }
        var header = family.bigEndian
        withUnsafeBytes(of: &header) { headerBytes in
            packet.withUnsafeBytes { packetBytes in
                var slices = [
                    iovec(iov_base: UnsafeMutableRawPointer(mutating: headerBytes.baseAddress), iov_len: headerBytes.count),
                    iovec(iov_base: UnsafeMutableRawPointer(mutating: packetBytes.baseAddress), iov_len: packetBytes.count),
                ]
                // A busy datagram queue drops packets without blocking the extension. TCP retries them.
                _ = writev(descriptor, &slices, 2)
            }
        }
    }

    private func deliverToSystem() {
        guard active else { return }
        var packets: [Data] = []
        var families: [NSNumber] = []
        for _ in 0..<64 {
            let length = buffer.withUnsafeMutableBytes { recv(descriptor, $0.baseAddress, $0.count, 0) }
            if length < 0 && errno == EINTR { continue }
            guard length > 4 else { break }
            let family = buffer.prefix(4).reduce(UInt32(0)) { ($0 << 8) | UInt32($1) }
            guard family == UInt32(AF_INET) || family == UInt32(AF_INET6) else { continue }
            packets.append(Data(buffer[4..<length]))
            families.append(NSNumber(value: family))
        }
        if !packets.isEmpty { flow.writePackets(packets, withProtocols: families) }
    }
}
