import { useId } from "react"
import { Info } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "../components/ui/popover"
import type { Translate } from "./model"
import "./routing.css"

const help = {
  mtu: ["单个 IP 包的最大字节数。一般沿用配置。若连接正常但部分页面一直加载，可以尝试从 1500 降到 1400。", "Largest IP packet in bytes. Keep the profile value unless pages stall on an otherwise working connection. Try 1400 instead of 1500."],
  ipv6: ["允许内核使用 IPv6 地址。若要查询 AAAA 记录，还要开启 DNS IPv6，并确保当前网络支持 IPv6。", "Allows IPv6 destinations. AAAA lookups also require DNS IPv6 and a working IPv6 network."],
  dnsIpv6: ["允许 DNS 返回 IPv6 地址。只有 IPv6 流量和这个选项都开启时才生效。", "Allow IPv6 answers. Both IPv6 traffic and DNS IPv6 must be on."],
  sniffer: ["尝试从 TLS 或 HTTP 连接中识别域名，便于按域名分流。与特定应用不兼容时可关闭。", "Use TLS or HTTP metadata to recover hostnames for domain routing. Turn off if an app is incompatible."],
  concurrent: ["同时尝试目标的多个地址，采用先连通的一个。可能缩短等待时间，也会建立更多连接。", "Race multiple destination addresses and use the first connection. This may reduce waits but creates more sockets."],
  dnsMode: ["Fake‑IP 先返回虚拟地址，连接时再按域名分流。Redir‑Host 返回解析地址，适合依赖真实 IP 的应用。", "Fake-IP returns a virtual address and keeps the domain for routing. Redir-Host returns resolved addresses for apps that require real IPs."],
  dnsRespectRules: ["让上游 DNS 请求也遵守分流规则。先设置代理节点 DNS，避免建立代理与解析节点域名互相等待。", "Route DNS requests through the rules. Configure proxy server nameservers first to avoid a bootstrap loop."],
  dnsPreferH3: ["优先尝试通过 HTTP/3 访问支持它的 DoH 上游。网络限制 UDP 时可以关闭。", "Prefer HTTP/3 with compatible DoH resolvers. Turn off on networks that block UDP."],
  tun: ["TUN 通过虚拟网卡处理应用流量，也能覆盖不读取系统代理设置的应用。系统代理仅对遵循系统设置的应用生效。", "TUN routes app traffic through a virtual network device. A system proxy only covers apps that honor the system setting."],
  hijack: ["仅在 TUN 和内置 DNS 都开启时，才把 53 端口请求交给内核。应用自带的加密 DNS 不受此项控制。", "Requires both TUN and built-in DNS. Captures queries on port 53, not encrypted DNS inside apps."],
  bypass: ["排除本地私网路由，便于连接打印机和 NAS。有效的虚拟地址池仍由 TUN 接管。", "Keep private routes outside the tunnel for printers and NAS devices. Active fake-IP ranges stay inside TUN."],
  port: ["本机应用可填写 127.0.0.1 和此端口。其他设备需要另行开启局域网代理。", "Apps on this device can use 127.0.0.1 and this port. Start LAN sharing separately for other devices."],
  sharing: ["先启动代理，在可信 Wi-Fi 或以太网上选择本机地址并开始共享。另一台设备在网络设置中选手动 HTTP 代理，填写下方地址、端口、账号和密码。支持 HTTPS 隧道，客户端须支持代理认证。HTTP 基本认证本身不加密，勿在公共网络使用。断开主代理后密码失效。", "Connect first. Choose an address on a trusted Wi-Fi or Ethernet network. On the other device set a manual HTTP proxy with the displayed host, port, user and password. HTTPS tunneling is supported. The client must support proxy authentication. HTTP Basic credentials are not encrypted. Avoid public Wi-Fi. Disconnecting expires the password."],
  chain: ["从上往下排列入口和出口。保存后，在策略组选择最后一跳，或让规则指向它。选择中途节点时会经过它前面的各跳。只列出当前配置中未绑定前置代理的静态节点，清空后恢复原有拨号方式。", "Order from entry to exit. After saving, select the final node in a group or route a rule to it. Intermediate nodes also use the hops above them. Only static nodes without a dialer are available. Clear to restore the original routing."],
  rules: ["与原规则集同名时替换来源，选择沿用规则可保留原匹配顺序。为新集合选定策略后，它会在订阅规则之前匹配。MRS 仅支持域名或 IP 段。", "Reuse a name to replace its source. Keep existing rules to preserve their order. New sets target a policy before subscription rules. MRS accepts domains or IP ranges."],
} as const

export type HelpKey = keyof typeof help

export function helpKey(key: string): HelpKey | undefined {
  return Object.prototype.hasOwnProperty.call(help, key) ? key as HelpKey : undefined
}

export function Help({ topic, label, t }: { topic: HelpKey; label: string; t: Translate }) {
  const id = useId()
  return <Popover><PopoverTrigger asChild>
    <Button type="button" className="context-info" size="icon-xs" variant="ghost" aria-label={t(label + "说明", "About " + label)}>
      <Info aria-hidden />
    </Button>
  </PopoverTrigger>
  <PopoverContent align="start" sideOffset={6} collisionPadding={14} className="context-note" aria-labelledby={id} data-glass-skip="">
    <strong id={id}>{label}</strong>
    <p>{t(help[topic][0], help[topic][1])}</p>
  </PopoverContent></Popover>
}
