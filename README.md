<h1 align="center">
  <img src="docs/images/banner.webp" alt="Lgclash" width="100%">
</h1>

<p align="center">
  <strong>基于 Mihomo v1.19.35 的 Android、macOS 和 Windows 代理客户端</strong>
</p>
<p align="center">
  <a href="https://github.com/Jsjismsk/Lgclash/releases/latest"><strong>下载 Android APK</strong></a> ·
  <a href="https://github.com/Jsjismsk/Lgclash/releases/latest"><strong>下载 macOS DMG</strong></a> ·
  <a href="https://github.com/Jsjismsk/Lgclash/releases/tag/v0.1.44"><strong>下载 Windows ZIP</strong></a> ·
  <a href="#动效演示">动效</a> ·
  <a href="#软件特色">特色</a> ·
  <a href="#使用方法">用法</a> ·
  <a href="#相关项目">相关项目</a>
</p>

## 目标

在手机、Mac 和 Windows 电脑上导入配置、选择节点、按规则分流。遇到网站打不开时，可以查看活动连接、命中的规则和实际经过的节点。

| 平台 | 安装包 | 使用说明 |
| --- | --- | --- |
| Android ARM64 | [最新 APK](https://github.com/Jsjismsk/Lgclash/releases/latest) | [首次连接](#首次连接) |
| macOS 13 及以上，Apple 芯片与 Intel | [通用 DMG](https://github.com/Jsjismsk/Lgclash/releases/latest) | [安装、网络接管和更新](apple/README.md) |
| Windows x64 预览版 | [v0.1.44 ZIP](https://github.com/Jsjismsk/Lgclash/releases/download/v0.1.44/Lgclash-Windows-x64-v0.1.44.zip) | [使用、构建和测试](windows/README.md) |

从 **v0.1.44** 起，三个客户端共用版本号。本次仅发布 Windows x64 预览包。Android 和 macOS 请在 [最新联合版本](https://github.com/Jsjismsk/Lgclash/releases/latest) 里选择 `.apk` 或 `.dmg`。Mac 旧版 v0.9.1 及更早版本需手动下载一次统一版，之后可在应用内更新。Mac 测试包使用本地签名，未经 Apple 公证。

## Windows

将 ZIP 完整解压后运行 `Lgclash.exe`。升级前请先从托盘退出旧版。程序使用普通权限，首次启用 TUN 时按提示授权安装服务。预览版尚未签名。

- 概览显示当前节点。规则模式按兜底规则解析策略组，实际请求的出口可在连接表格查看。
- 在代理页置顶常用策略组。配置里的 `proxy-groups[].icon` 支持 HTTPS 图片直链。
- 在连接页按列排序、选择显示列或暂停刷新快照。实时流量图支持悬停与方向键查看历史速率。
- 在右上角打开性能监视器，查看应用的 GPU 3D 占用、界面回调频率与帧间隔。可单独调整动效功耗。

## 项目与反馈

本项目全部由 AI 生成。维护精力有限，使用中可能遇到 bug。项目承诺不植入任何后门，源代码和构建步骤公开，欢迎审阅和体验。当前暂不接收 Pull Request。遇到问题可提 Issue，使用心得和建议欢迎发到 Discussions。 [Issues](https://github.com/Jsjismsk/Lgclash/issues) · [Discussions](https://github.com/Jsjismsk/Lgclash/discussions)

## macOS

![macOS 概览，显示连接状态、代理模式和上下行速率](docs/images/macos.webp)

*截图使用示例配置和模拟流量。*

1. 打开 DMG，将 Lgclash 拖到「应用程序」。进入「配置 → 导入配置」，填写 HTTPS 订阅链接，或选择本地文件、粘贴节点列表。
2. 在「代理」页点击节点旁的仪表图标，或点击「一键测速」。配置中已有的节点在未连接时也能测速。远程提供者的其余节点由内核在连接后加载。
3. 在「概览」点击「开始连接」。可选系统代理、TUN 或仅开放本地端口。切换页面时，实时流量图会继续记录本次连接的数据。

连接多个网站都出现同一节点的 `i/o timeout` 时，先到「代理」测速，或在「节点故障切换」中选择包含多个代理节点的手动组。连续拨号失败后会尝试同组其他代理，保留原手选记录。详见 [macOS 使用说明](apple/README.md)。

「连接」页可按开始时间、总流量、上传量、下载量、上传速率或下载速率排序。点击排序方向按钮切换升降序。硬件加速位于「设置 → 外观」，默认自动。

在「设置 → 应用更新」或菜单栏「Lgclash → 检查更新」手动检查。自动检查和下载可以关闭。安装包通过 SHA-256 校验后，由你确认打开。

## 动效演示

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/motion/connect-still.webp">
    <img src="docs/motion/connect.webp" width="32%" alt="向右滑动启动代理，光球随连接状态变化，计时器和流量读数开始更新">
  </picture>
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/motion/glass-still.webp">
    <img src="docs/motion/glass.webp" width="32%" alt="滑动玻璃透明度，字体与背景卡片同步响应，再切换到深色主题">
  </picture>
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/motion/usage-still.webp">
    <img src="docs/motion/usage.webp" width="32%" alt="切换流量统计周期，在分开的液态玻璃卡片中浏览柱状图和每日流量">
  </picture>
</p>
<p align="center">
  <a href="docs/motion/connect.webp">滑动连接</a>
  &nbsp; · &nbsp; <a href="docs/motion/glass.webp">透明度与深色主题</a>
  &nbsp; · &nbsp; <a href="docs/motion/usage.webp">流量柱状图</a>
  <br>
  <sub>录制自 Lgclash 的 Android 模拟器界面，使用示例配置和模拟流量数据。</sub>
</p>

<details>
<summary>查看动态背景和 Android 截图</summary>

<p align="center">
  <img src="docs/images/home.webp" width="32%" alt="主页显示连接时长、实时上下行速率和代理模式">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/motion/backgrounds-still.webp">
    <img src="docs/motion/backgrounds.webp" width="32%" alt="在深色主题中依次预览极光、丝绸和星河背景">
  </picture>
  <img src="docs/images/usage.webp" width="32%" alt="深色外观下的流量统计，柱状图和每日列表分别放在玻璃卡片中">
</p>

</details>

## 软件特色

以下功能和操作路径适用于 Android。Mac 版请参阅 [Apple 版使用说明](apple/README.md)。

- **看清每次连接**　从应用图标找到对应的请求，查看目标、匹配规则、代理链和流量。切到 DNS 请求，可以核对查询类型、返回码、解析结果和耗时。
- **按策略组选择节点**　沿用配置里的分组、顺序和图标。用统一延迟测试比较整组节点，也能单独重测一个节点。
- **管理多份配置**　每份配置独立记住节点选择。支持单独同步或一键更新全部，下载或校验失败时保留上次可用的配置。
- **两种接管方式**　默认使用双栈 TUN。Android 10 及以上还可单独或同时开启系统代理。每份订阅可以独立覆写 IPv6、DNS 和分流规则。
- **按应用分流**　在 Android 上选择哪些应用通过 VPN，按天查看近 30 天的上下行用量。
- **本地加密备份**　把配置、节点选择和设置保存为加密文件，换机时预览并恢复。
- **自定义玻璃界面**　主页光球随连接状态变化。浅色、深色和跟随系统三种外观，可搭配 1 至 7 种主题色、67 款 React Bits 动态背景、纯色或自己的照片。全局透明度同时调节标签栏、连接轨道、设置菜单和内容卡片。

## 使用方法

### 首次连接

1. **安装应用**　从 [GitHub Releases](https://github.com/Jsjismsk/Lgclash/releases/latest) 下载以 `android-arm64-v8a.apk` 结尾的安装包。适用于 Android 7.0 及以上的 ARM64 设备。请自备可信的 HTTPS 订阅链接。
2. **导入订阅**　在「配置」点右上角的「＋」→「从链接添加」，粘贴或输入 HTTPS 订阅链接。可填写配置名称，留空则使用订阅域名。链接支持 Clash／Mihomo 配置、节点提供器、节点数组和常见的纯文本或 Base64 节点列表，解压后的文件上限为 4 MiB。节点协议和规则以 Mihomo 支持的范围为准。导入成功后，底栏会出现「代理」。
3. **选择模式和节点**　第一次使用建议在主页选「规则」，按配置分流。「全局」使用 GLOBAL 策略组，「直连」直接访问目标。进入「代理」展开手动策略组即可选节点，自动组由内核选择。
4. **启动代理**　回到主页，向右滑动「滑动启动代理」，按系统提示允许建立 VPN。看到「已连接」后即可使用。要停止时，点主页的「断开代理」或使用通知栏操作。

两端获取订阅时使用 `mihomo/1.19.35`，下载总时限为 20 秒。代理已启动时，更新使用当前分流规则。未启动时由系统网络直接请求。下载或校验失败会保留上次可用的配置。

部分远程节点需要连接后才会加载。主页的「规则」「全局」「直连」决定 Mihomo 如何转发已收到的流量。

规则模式下，代理页显示配置里的策略组。切到全局模式时会额外显示 `GLOBAL` 策略组。直连模式下无需选择节点。

### 应用更新

打开「设置 → 关于」，点「检查更新」可从 GitHub Releases 检查和下载新版本。「自动检查并下载更新」默认开启，应用打开时会定期检查。安装包下载并通过校验后，点 Toast 或关于页里的「安装」，再按 Android 提示确认。首次安装更新可能需要在系统设置中允许 Lgclash 安装应用。 [GitHub Releases](https://github.com/Jsjismsk/Lgclash/releases)

### 从控制中心连接

1. 导入订阅并选好配置和节点。在「设置 → 常规」点「添加到控制中心」，按系统提示确认。
2. 如果没有出现添加提示，下拉展开快捷设置，点「编辑」，把 **Lgclash** 拖到常用区域。
3. 点一下快捷开关，首次使用需确认 Android 的 VPN 授权。授权有效时，即使已从最近任务中划掉应用，也可以直接按上次选中的配置启动。再点一次即可断开。

开关点亮表示代理已连接。长按可打开应用。连接期间 Android 的 VPN 前台服务会继续运行，断开后停止。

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

在「前置规则」输入一条 Clash 格式的规则，例如 `DOMAIN-SUFFIX,example.org,DIRECT`，点加号插入首行并保存。规则模式下，当前配置的前置规则最先匹配，其余请求按既有规则处理。

「高级 YAML 覆写」支持嵌套配置。例如，在一份订阅上启用双栈和 IPv6 解析，可以填入下面的片段。

```yaml
ipv6: true
dns:
  enable: true
  ipv6: true
```

应用依次读取订阅原文、本配置 YAML 和已勾选的单项控件，后面的设置优先。可覆写 DNS、嗅探、Hosts、规则、节点、策略组和提供器。YAML 的 `tun` 下只允许覆写 `mtu`。拥塞控制、DNS 劫持、包含和排除路由在「高级配置 → TUN 配置」中设置。映射逐项合并，列表整体替换。更新订阅会保留覆写，点「清除本配置覆写」并保存可恢复继承。

### 查看请求

在「设置 → 请求 → 普通请求」可按时间、总流量、上传量、下载量或上下行速率排序。列表右侧显示当前排序指标。首次采样及已结束的连接没有实时速率，显示为「—」。

Android 10 及以上设备可在普通请求中显示来源应用的图标与名称。点开详情可看包名、UID、协议和连接地址，也能按应用名、包名或 UID 搜索。DNS 请求记录查询时的应答和耗时。内核能把应答关联到具体连接时，DNS 详情也可显示对应的应用。

打开「设置 → 请求」，在浏览器里访问一个网站，再回到应用搜索域名。点一条记录可查看详情。

| 想了解什么 | 在哪里看 |
| --- | --- |
| 域名解析到了哪个地址，花了多久？ | 「DNS 请求」查看返回的 IP、返回码和解析耗时。应用自行加密的 DNS 查询只能看到外层连接。 |
| 连接走了哪个节点，是否成功？ | 「普通请求」查看连接状态、匹配规则和代理链。记录按 TCP 连接或 UDP 会话统计，同一连接上的多次 HTTP 请求共用一条记录。 |

翻看历史时列表会暂停刷新，点「回到最新」可继续跟踪。两类记录各保留最近 300 条，只存在本次 VPN 会话的内存中。暂停刷新时仍会记录。右上角的垃圾桶只清空当前分类的记录，断开代理后两类记录都会清除。

DNS 请求页收集内置解析器的上游查询，包含应用查询、规则匹配和直连解析。只开启系统代理时，Android 系统 DNS 仍由系统处理。

DNS 记录在请求发生时生成。日志记录当次应答返回的地址。打开、刷新或搜索日志都不会重新解析历史域名。

**Fake-IP** 查询会返回配置分配的虚拟地址。需要观察上游返回的实际地址时，可以把相关域名列入 Fake-IP 过滤，或在配置覆写中切换到 `redir-host`。

代理运行时，在「设置 → 请求 → DNS 请求」点「清空 DNS 缓存」，可让 Mihomo 重新查询之前缓存的域名。这个操作会保留请求记录和当前连接，Android 系统及其他应用的缓存不受影响。

### 管理网络与数据

打开「设置」管理网络与本地数据。

| 菜单 | 使用方法 |
| --- | --- |
| 访问控制 | 选择「全部应用」「仅所选」或「排除所选」，可用「智能选择」推荐代理或直连应用，再手动调整并保存。连接期间保存会自动重启代理。 |
| 资源 | 离线切换 MetaCubeX 或 Loyalsoldier 的内置数据库。在线更新和自定义 HTTPS 下载需要先启动代理，使用 GLOBAL 选中的节点。所有配置共用所选 GeoSite 数据。Android 的国家和地区规则使用内置 GeoIP.dat。`IP-ASN` 和 `SRC-IP-ASN` 规则需要额外的 ASN.mmdb，当前 Android 安装包未包含该文件。 |
| 流量使用情况 | 切换今天、近 7 天或近 30 天。统计仅保存每天的上传和下载字节数，可随时清空。 |
| 高级配置 | 选择接管方式、TUN 拥塞控制、路由、DNS 劫持、系统代理端口和测速超时。绕过域名每行一个。 |
| 语言与常规 | 在「语言」选择简体中文、English 或跟随系统。在「常规」添加控制中心快捷开关，设置主页流量刷新频率、流量显示及页面切换动画。 |

「备份与恢复」通过 Android 文件选择器读写加密的 `.lscla` 文件。输入至少 8 个字符的密码并保存。恢复时输入密码、选择文件并核对预览。确认后会替换当前配置和设置，包括接管方式、系统代理端口、独立覆写、访问控制与 DNS。请妥善保管密码。背景照片、请求记录与流量历史不会写入备份。

### 日常操作

- **更新订阅**　在「配置」点文件名切换配置，点右侧同步按钮更新单份，点顶部同步按钮更新全部。运行中切换或更新当前配置时会自动重启，删除最后一份配置时代理会停止。行尾「⋯」可以查看原文、管理覆写或删除配置。订阅链接和配置原文可能含有密钥，请勿分享。
- **修改名称**　重新导入同一链接并填写新名称即可。单独同步、全部同步、备份恢复或留空重新导入都会保留原名。
- **更新分流资源**　先在主页启动代理，再到「设置 → 资源」更新。规则模式下也会通过 GLOBAL 当前选中的代理节点下载。若提示没有可用出口，先切换到全局模式，在「代理 → GLOBAL」选择可用节点。下载失败会保留原数据库，不会改用直连。
- **查看订阅余量**　同步按钮左侧的圆环显示服务商上次返回的剩余流量百分比，文件名下方显示本地时区的到期日期。已有订阅请先同步一次。不限量或计量信息不完整时隐藏圆环，到期时间无效时隐藏日期。
- **比较延迟**　在「代理」展开策略组，点「测试延迟」批量测试，或点节点右侧的波形、毫秒数单独测试。
- **调整外观**　在「设置 → 主题」拖动色样排序，第一位为主色。选中色样后点右侧色值，在二维取色板中选色或输入 HEX，点「应用」。「玻璃透明度」覆盖导航、标签栏、滑动连接轨道、配置与代理面板、设置菜单、字体与背景卡片，以及请求和流量页面。
- **硬件加速**　在「设置 → 主题」选择自动、开启或关闭。自动模式限制背景渲染分辨率，只有选中的预览持续播放。关闭时使用静态背景、预览与光球。
- **预览背景**　缩略图右上角显示背景名称，左下角的勾表示当前选择。预览随主题色更新，离开屏幕时暂停，退出主题页才释放。将背景强度调到 100% 可显示原色和完整对比度。关闭「背景动效」或开启系统的「减少动态效果」可使用静态画面。
- **查看相关项目**　在「设置 → 关于」浏览项目图标，点击下方的地址卡即可在浏览器中打开对应的 GitHub 仓库。
- **更换字体**　在「设置 → 主题 → 字体」点开字体卡片，预览并选择系统默认或 15 款内嵌字体。拖动滑块可将字号调整到 85%～130%。点「重置」只会恢复系统字体和 100% 字号。

## 相关项目

- [**FlClash**](https://github.com/concord-net/FlClash)　策略组选择、配置覆写和请求日志的交互设计参考。
- [**Mihomo**](https://github.com/MetaCubeX/mihomo/tree/v1.19.35)　Android 和 macOS 均使用这个版本进行配置解析、代理连接、规则分流和 DNS 解析。
- [**Tauri 2**](https://v2.tauri.app/)　连接 React 界面与 Android 原生服务。
- [**Liquid Glass UI**](https://github.com/bilalgursen/liquid-glass)　提供滑动确认、标签栏、按钮和对话框等玻璃控件。
- [**React Bits**](https://github.com/DavidHDev/react-bits)　提供主页光球、页面入场、节点展开和动态背景等动效。

## 致谢

感谢 [FlClash](https://github.com/concord-net/FlClash) 团队分享跨平台代理客户端的设计与实现，感谢 Mihomo 的贡献者维护内核及配置生态。

感谢 [MetaCubeX/meta-rules-dat](https://github.com/MetaCubeX/meta-rules-dat) 和 [Loyalsoldier/v2ray-rules-dat](https://github.com/Loyalsoldier/v2ray-rules-dat) 提供 GeoIP 和 GeoSite 数据。GeoIP 数据包含 [MaxMind](https://www.maxmind.com/) 提供的 GeoLite2 数据。内置的 Country.mmdb 由 [DB-IP](https://db-ip.com/) 提供。

其他依赖、数据来源和许可条款见[第三方声明](THIRD_PARTY_NOTICES.txt)。
