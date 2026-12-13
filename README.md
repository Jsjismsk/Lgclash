<h1 align="center">
  <img src="docs/images/banner.webp" alt="Liquid Glass Proxy" width="100%">
</h1>

<p align="center">
  <strong>基于 Mihomo 的 Android 代理客户端</strong>
</p>
<p align="center">
  <a href="https://github.com/Jsjismsk/Lscla/releases/latest"><strong>下载 APK</strong></a> ·
  <a href="#动效演示">动效</a> ·
  <a href="#软件特色">特色</a> ·
  <a href="#使用方法">用法</a> ·
  <a href="#相关项目">相关项目</a>
</p>

## 目标

让你在手机上快速连上代理，也能看清流量去了哪里。日常使用时，滑动一下就能按配置分流。遇到网站打不开时，可以查域名解析结果、命中的规则和实际经过的节点。

## 动效演示

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/motion/connect-still.webp">
    <img src="docs/motion/connect.webp" width="32%" alt="向右滑动启动代理，光球随连接状态变化，计时器和流量读数开始更新">
  </picture>
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/motion/proxy-still.webp">
    <img src="docs/motion/proxy.webp" width="32%" alt="展开节点选择策略组，测试整组延迟后切换到东京节点">
  </picture>
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/motion/backgrounds-still.webp">
    <img src="docs/motion/backgrounds.webp" width="32%" alt="在深色主题中依次预览星河、丝绸和极光背景">
  </picture>
</p>
<p align="center">
  <a href="docs/motion/connect.webp">滑动连接</a>
  &nbsp; · &nbsp; <a href="docs/motion/proxy.webp">测速选点</a>
  &nbsp; · &nbsp; <a href="docs/motion/backgrounds.webp">切换背景</a>
  <br>
  <sub>演示使用示例配置，流量和延迟均为模拟数据。</sub>
</p>

<details>
<summary>查看 Android 截图 · 主页、请求与主题</summary>

<p align="center">
  <img src="docs/images/home.webp" width="32%" alt="主页显示连接时长、实时上下行速率和代理模式">
  <img src="docs/images/requests.webp" width="32%" alt="请求页实时显示来源应用图标、测试域名、连接状态和代理链">
  <img src="docs/images/theme.webp" width="32%" alt="深色主题下的七色光球与弹出式二维取色板">
</p>

</details>

## 软件特色

- **看清每次连接**　从应用图标找到对应的请求，查看目标、匹配规则、代理链和流量。切到 DNS 请求，可以核对查询类型、返回码、解析结果和耗时。
- **按策略组选择节点**　沿用配置里的分组、顺序和图标。用统一延迟测试比较整组节点，也能单独重测一个节点。
- **管理多份配置**　每份配置独立记住节点选择。支持单独同步或一键更新全部，下载或校验失败时保留上次可用的配置。
- **两种接管方式**　默认使用双栈 TUN。Android 10 及以上还可单独或同时开启系统代理。每份订阅可以独立覆写 IPv6、DNS 和分流规则。
- **按应用分流**　在 Android 上选择哪些应用通过 VPN，按天查看近 30 天的上下行用量。
- **本地加密备份**　把配置、节点选择和设置保存为加密文件，换机时预览并恢复。
- **自定义玻璃界面**　主页光球随连接状态变化。浅色、深色和跟随系统三种外观，可搭配 1 至 7 种主题色、67 款 React Bits 动态背景、纯色或自己的照片。

## 使用方法

### 首次连接

1. **安装应用**　从 [GitHub Releases](https://github.com/Jsjismsk/Lscla/releases/latest) 下载以 `android-arm64-v8a.apk` 结尾的安装包。适用于 Android 7.0 及以上的 ARM64 设备。请自备可信的 HTTPS 订阅链接。
2. **导入订阅**　在「配置」点右上角的「＋」→「从链接添加」，粘贴链接，点「添加配置」。链接需返回完整的 Mihomo YAML，大小不超过 4 MiB。导入成功后，底栏会出现「代理」。
3. **选择模式和节点**　第一次使用建议在主页选「规则」，按配置分流。「全局」使用 GLOBAL 策略组，「直连」直接访问目标。进入「代理」展开手动策略组即可选节点，自动组由内核选择。
4. **启动代理**　回到主页，向右滑动「滑动启动代理」，按系统提示允许建立 VPN。看到「已连接」后即可使用。要停止时，点主页的「断开代理」或使用通知栏操作。

部分远程节点需要连接后才会加载。主页的「规则」「全局」「直连」决定 Mihomo 如何转发已收到的流量。

### 选择流量接管方式

打开「设置 → 高级配置 → 流量接管」，至少开启一项再保存。连接期间保存会自动重启代理。三种组合都需要 Android VPN 授权。

| 选择 | 哪些流量会交给 Mihomo |
| --- | --- |
| 仅 TUN（默认） | 接管「访问控制」范围内应用的 IPv4 流量，按配置启用 IPv6 和内置 DNS。 |
| 仅系统代理 | 遵循 Android 代理设置的应用会通过本机代理发送 HTTP 和 HTTPS 请求。其他流量和系统 DNS 仍走原网络。 |
| TUN + 系统代理 | 支持系统代理的应用可以直接使用本机代理，其余受管流量由 TUN 接管。 |

系统代理需要 Android 10 及以上，默认使用 `127.0.0.1:7890`。端口被占用时，可在同一页面改为 1024–65535 范围内的空闲端口。代理端口仅对本机开放，其他应用也能手动连接该端口。「访问控制」决定 VPN 和系统代理设置适用于哪些应用。

在主页点「连接详情」可核对实际接管方式、代理地址及生效的网络参数。接管方式和本机端口由应用管理，订阅中的 `tun.enable` 和监听端口不会改变它们。

### 按配置调整 IPv6 和 DNS

在「配置 → ⋯ → 配置覆写」查看这份订阅的原始值。默认按配置运行，字段只读。打开「启用覆写」，勾选要修改的字段后再调整值。未勾选或留空的字段沿用订阅。关闭覆写并保存可暂时停用这份草稿，之后可重新启用。修改运行中的配置后，代理会自动重启。

| 选项 | 跟随配置时的行为 |
| --- | --- |
| IPv6 流量 | 读取 `ipv6`，未写时开启。开启 TUN 时，关闭 IPv6 会阻止受管应用的 IPv6 流量绕过 VPN。 |
| 内置 DNS | 读取 `dns.enable`，未写时开启。关闭后使用 Android 提供的 DNS，内置 DNS 请求日志随之停用。 |
| DNS IPv6 | 读取 `dns.ipv6`，未写时关闭。内置 DNS 仅在 IPv6 流量和 DNS IPv6 都开启时返回 AAAA 记录。 |
| TUN MTU | 在「配置覆写 → 常规」读取 `tun.mtu`，未写时使用 1500。 |

「设置 → 高级配置 → TUN 配置」中的 DNS 劫持取决于内置 DNS。两者都开启时，TUN 会将发往 53 端口的 TCP 和 UDP 请求交给内置 DNS。关闭内置 DNS 后由系统解析，劫持暂停。

「配置覆写」支持 Hosts、系统 Hosts、遵循规则、HTTP/3、缓存算法、Fake IP 过滤和五类 DNS 服务器列表。每行填写一个地址。启用「遵循分流规则」时需提供代理节点 DNS。可指定本机监听地址，例如 `127.0.0.1:1053`，端口范围为 1024–65535。

在「前置规则」输入一条 Mihomo 规则，例如 `DOMAIN-SUFFIX,example.org,DIRECT`，点加号插入首行并保存。规则模式下，当前配置的前置规则最先匹配，其余请求按既有规则处理。

「高级 YAML 覆写」支持嵌套配置。例如，在一份订阅上启用双栈和 IPv6 解析，可以填入下面的片段。

```yaml
ipv6: true
dns:
  enable: true
  ipv6: true
```

应用依次读取订阅原文、本配置 YAML 和已勾选的单项控件，后面的设置优先。可覆写 DNS、嗅探、Hosts、规则、节点、策略组和提供器。YAML 的 `tun` 下只允许覆写 `mtu`。协议栈、DNS 劫持、包含和排除路由在「高级配置 → TUN 配置」中设置。映射逐项合并，列表整体替换。更新订阅会保留覆写，点「清除本配置覆写」并保存可恢复继承。

### 查看请求

从 v0.1.17 起，Android 10 及以上设备可在普通和 DNS 请求中显示来源应用的图标与名称。点开详情可看包名，也能按应用名或包名搜索。系统解析、共享身份、应用不可见或连接过短时，系统可能无法确认来源，此时显示通用图标。

打开「设置 → 请求」，在浏览器里访问一个网站，再回到应用搜索域名。点一条记录可查看详情。

| 想了解什么 | 在哪里看 |
| --- | --- |
| 域名解析到了哪个地址，花了多久？ | 「DNS 请求」查看返回的 IP、CNAME、返回码和解析耗时。应用自行加密的 DNS 查询只能看到外层连接。 |
| 连接走了哪个节点，是否成功？ | 「普通请求」查看连接状态、匹配规则和代理链。记录按 TCP 连接或 UDP 会话统计，同一连接上的多次 HTTP 请求共用一条记录。 |

翻看历史时列表会暂停刷新，点「回到最新」可继续跟踪。两类记录各保留最近 300 条，只存在本次 VPN 会话的内存中。暂停刷新时仍会记录。右上角的垃圾桶只清空当前分类的记录，断开代理后两类记录都会清除。

DNS 请求页展示 TUN 交给内置 DNS 的查询。仅开启系统代理时，应用的系统 DNS 查询不会出现在这里。

使用 Fake-IP 时，列表优先显示当前配置解析出的真实 IP。点开详情可以对照应用收到的 Fake-IP、原返回码和响应耗时。查看 DNS 日志时，Mihomo 会先读取有效缓存，缺少结果时按当前配置向上游补查。补查结果可能与远端代理实际连接的地址不同。

代理运行时，在「设置 → 请求 → DNS 请求」点「清空 DNS 缓存」，可让 Mihomo 重新查询之前缓存的域名。这个操作会保留请求记录和当前连接，Android 系统及其他应用的缓存不受影响。

### 管理网络与数据

打开「设置」管理网络与本地数据。

| 菜单 | 使用方法 |
| --- | --- |
| 访问控制 | 选择「全部应用」「仅所选」或「排除所选」，搜索并勾选应用后保存。连接期间保存会自动重启代理。 |
| 资源 | 选择 MetaCubeX 或 Loyalsoldier 的内置 GeoIP 和 GeoSite 数据库，在线更新或填写自定义 HTTPS 直链。所有配置共用所选资源。 |
| 流量使用情况 | 切换今天、近 7 天或近 30 天。统计仅保存每天的上传和下载字节数，可随时清空。 |
| 高级配置 | 选择接管方式、TUN 协议栈、路由、DNS 劫持、系统代理端口和测速超时。绕过域名每行一个。 |
| 语言与常规 | 在「语言」选择简体中文、English 或跟随系统。在「常规」设置主页流量刷新频率、流量显示及页面切换动画。 |

「备份与恢复」通过 Android 文件选择器读写加密的 `.lscla` 文件。输入至少 8 个字符的密码并保存。恢复时输入密码、选择文件并核对预览。确认后会替换当前配置和设置，包括接管方式、系统代理端口、独立覆写、访问控制与 DNS。请妥善保管密码。背景照片、请求记录与流量历史不会写入备份。

### 日常操作

- **更新订阅**　在「配置」点文件名切换配置，点右侧同步按钮更新单份，点顶部同步按钮更新全部。运行中切换或更新当前配置时会自动重启，删除最后一份配置时代理会停止。行尾「⋯」可以查看原文、管理覆写或删除配置。订阅链接和配置原文可能含有密钥，请勿分享。
- **查看订阅余量**　同步按钮左侧的圆环显示服务商上次返回的剩余流量百分比，文件名下方显示本地时区的到期日期。已有订阅请先同步一次。不限量或计量信息不完整时隐藏圆环，到期时间无效时隐藏日期。
- **比较延迟**　在「代理」展开策略组，点「测试延迟」批量测试，或点节点右侧的波形、毫秒数单独测试。
- **调整外观**　在「设置 → 主题」拖动色样排序，第一位为主色。选中色样后点右侧色值，在二维取色板中选色或输入 HEX，点「应用」。「玻璃透明度」同时控制底部导航、主页模式、配置行、行尾「⋯」菜单、覆写面板和代理策略组。
- **预览背景**　缩略图右上角显示背景名称，左下角的勾表示当前选择。预览随主题色更新，离开屏幕时暂停，退出主题页才释放。将背景强度调到 100% 可显示原色和完整对比度。关闭「背景动效」或开启系统的「减少动态效果」可使用静态画面。
- **查看相关项目**　在「设置 → 关于」浏览项目图标，点击下方的地址卡即可在浏览器中打开对应的 GitHub 仓库。
- **更换字体**　在「设置 → 主题 → 字体」点开字体卡片，预览并选择系统默认或 15 款内嵌字体。拖动滑块可将字号调整到 85%～130%。点「重置」只会恢复系统字体和 100% 字号。

## 相关项目

- [**FlClash**](https://github.com/concord-net/FlClash)　策略组选择、配置覆写和请求日志的交互设计参考。
- [**Mihomo**](https://github.com/MetaCubeX/mihomo/tree/v1.19.35)　应用内嵌的代理内核，负责节点连接、规则分流和 DNS 解析。
- [**Tauri 2**](https://v2.tauri.app/)　连接 React 界面与 Android 原生服务。
- [**Liquid Glass UI**](https://github.com/bilalgursen/liquid-glass)　提供滑动确认、标签栏、按钮和对话框等玻璃控件。
- [**React Bits**](https://github.com/DavidHDev/react-bits)　提供主页光球、页面入场、节点展开和动态背景等动效。

## 致谢

感谢 [FlClash](https://github.com/concord-net/FlClash) 团队分享跨平台代理客户端的设计与实现，也感谢 [MetaCubeX](https://github.com/MetaCubeX) 团队和 [Mihomo](https://github.com/MetaCubeX/mihomo/tree/v1.19.35) 的贡献者持续维护代理内核。

感谢 [MetaCubeX/meta-rules-dat](https://github.com/MetaCubeX/meta-rules-dat) 和 [Loyalsoldier/v2ray-rules-dat](https://github.com/Loyalsoldier/v2ray-rules-dat) 提供 GeoIP 和 GeoSite 数据。GeoIP 数据包含 [MaxMind](https://www.maxmind.com/) 提供的 GeoLite2 数据。

其他依赖、数据来源和许可条款见[第三方声明](THIRD_PARTY_NOTICES.txt)。
