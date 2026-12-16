#pragma once

#include <cstdint>
#include <string>

namespace LgTun {
inline constexpr wchar_t serviceName[] = L"LgclashTun";
inline constexpr wchar_t helperName[] = L"LgclashTunService.exe";
inline constexpr wchar_t pipeName[] = LR"(\\.\pipe\Lgclash.Tun.v1)";
inline constexpr wchar_t serviceArg[] = L"--service-v1";
inline constexpr std::uint32_t magic = 0x3147544c;
inline constexpr std::uint32_t ready = 0x59444c47;
inline constexpr std::uint32_t release = 0x454c4c47;

// No paths, routing rules, controller credentials or YAML cross this boundary.
struct Request {
    std::uint32_t version = magic;
    std::uint32_t corePid = 0;
    std::uint32_t mixedPort = 0;
    std::uint32_t dnsPort = 0;
    std::uint32_t mtu = 1500;

    bool valid() const {
        return version == magic && corePid > 0 && mixedPort >= 1024 && mixedPort <= 65535
            && (!dnsPort || (dnsPort != mixedPort && dnsPort >= 1024 && dnsPort <= 65535))
            && mtu >= 1280 && mtu <= 9000;
    }
};
static_assert(sizeof(Request) == 20);

inline std::string configuration(const Request &r)
{
    if (!r.valid())
        return {};
    // All egress from this core is loopback. The ordinary user core owns policy,
    // endpoint resolution and the outbound physical-interface binding.
    std::string yaml =
        "mode: rule\nallow-lan: false\nipv6: true\nlog-level: info\n"
        "geo-auto-update: false\nprofile: {store-selected: false}\n"
        "proxies:\n  - {name: Local, type: socks5, server: 127.0.0.1, port: "
        + std::to_string(r.mixedPort) + ", udp: true}\n"
        "rules: [\"MATCH,Local\"]\n"
        "tun:\n  enable: true\n  device: LgclashTun\n  stack: mixed\n"
        "  auto-route: true\n  auto-detect-interface: false\n"
        "  strict-route: false\n  mtu: " + std::to_string(r.mtu) + "\n";
    if (r.dnsPort) {
        const auto dns = "\"127.0.0.1:" + std::to_string(r.dnsPort) + "\"";
        yaml += "  dns-mode: native\n  dns-hijack: [\"any:53\"]\n"
                "dns:\n  enable: true\n  enhanced-mode: fake-ip\n"
                "  fake-ip-filter: [\"localhost\", \"+.lan\", \"+.local\"]\n"
                "  default-nameserver: [" + dns + "]\n  nameserver: [" + dns + "]\n";
    } else {
        yaml += "  dns-mode: disabled\n  dns-hijack: []\n";
    }
    return yaml;
}
}
