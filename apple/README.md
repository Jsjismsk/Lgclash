# Lgclash for Apple

macOS 和 Android 均嵌入 [MetaCubeX/Mihomo v1.19.35](https://github.com/MetaCubeX/mihomo/releases/tag/v1.19.35)。macOS 使用 AppKit 和 WKWebView，独立的 `lgclash-core` 进程运行 Mihomo。iOS 的 Packet Tunnel 仍使用原有 Concord 适配层。

- `web/` 是共享界面，复用项目原有的 Strands 光球与应用标志。
- `macos/` 提供 AppKit、WKWebView 和独立 Mihomo 进程。应用支持本地 HTTP / SOCKS 代理、macOS 系统代理和 Mihomo TUN。系统代理作用于遵循系统代理设置的应用，TUN 通过虚拟网卡接管设备流量。
- `ios/` 提供 UIKit、WKWebView 和 Network Extension 数据包隧道。应用和扩展使用同一 App Group，真机安装需要分别签名。

## 安装和更新

macOS 13 及以上可下载 [Lgclash 通用安装包](https://github.com/Jsjismsk/Lgclash/releases/latest)，支持 Apple 芯片和 Intel。打开 DMG，将 Lgclash 拖到「应用程序」。此版本使用本地签名，未经 Apple 公证。发布页附有 SHA-256 校验文件。

从浏览器下载的测试版可能在首次打开时收到 macOS 的「无法验证开发者」提示。先确认来源并核对校验和。若已尝试打开且确定可信，在「系统设置 → 隐私与安全性」里选择「仍要打开」，参见 [Apple 的应用安全说明](https://support.apple.com/zh-cn/102445)。系统对应用的验证和安装 TUN 服务时的管理员授权是两次独立检查。

在「设置 → 应用更新」或菜单栏「Lgclash → 检查更新」手动检查。默认开启「自动检查并下载更新」，应用在前台时每 6 小时检查一次。关闭后仍可手动检查和下载。自 v0.1.43 起，Android 和 macOS 统一使用 `vX.Y.Z` 标签，Mac 更新器只下载通用 DMG。旧的 v0.9.1 及更早版本需要从发布页手动安装一次统一版，之后可以正常自动更新。

有新版本时，应用下载并核对文件大小和 GitHub 提供的 SHA-256。点通知或设置中的「打开安装包」时会再次校验。退出旧版，再把新版拖到「应用程序」中替换。应用不会静默安装。

## 窗口和外观

拖住标题栏、侧栏空白处或窗口内沿可移动窗口。最外侧边缘保留缩放，编辑框内可以选字复制。普通标签不会因拖动而被选中。

从侧栏「外观」或主界面右上角的调节按钮进入。玻璃透明度拖动时立即预览，停下后自动保存。概览使用 Strands 光球显示连接状态，并将流量、网络设置与代理模式分区排列。在「主色组」拖动 1–7 种颜色调整光球与背景的配色。第一种还用于按钮和选中标记。「按用途配色」可独立设置上传、下载、辅助色、深色基调、玻璃高光和玻璃冷调。设置页可以随时切换简体中文或 English。

使用 ⌘K 可直接前往外观方案、图标与布局、光球外环和流畅度检测。在「图标与布局」可选默认 Lucide 和 15 套离线图标。在「外观方案与日夜」生成的外观码可与 Android 分享配色和图标。

动态背景收录 67 款可无素材运行的 React Bits 效果。可见预览使用当前配色实时绘制，最多同时准备两张，等待时显示 Lattice Loader。已绘制的缩略图在当前外观页保留，滚动或筛选后可以继续使用。 [React Bits 背景目录](https://reactbits.dev/c/backgrounds) · [React Bits 动画目录](https://reactbits.dev/c/animations)

在「设置 → 外观 → 硬件加速」切换渲染模式。「自动」检测 WebGL 2，按窗口大小限制背景绘制量，悬停时播放预览。「开启」优先高分辨率和实时玻璃折射。「关闭」将背景、光球和反射改为静态效果。系统仍由 WebKit 负责图形合成。

拖动色块时，相邻色块实时让位，松开后保存。拖动时按 Esc 可取消，聚焦色块后按 Alt 加左右方向键可逐格调整。

光标可切换玻璃指针、Glow Cursor、Ribbons、Target Cursor 和 Crosshair。Ribbons 只显示光带拖尾。Target Cursor 和 Crosshair 在悬停时用四角框标出控件、独立图标和标题，也适用于应用内的弹窗和菜单。原生文件选择器由 macOS 管理。

## 界面动效

React Bits 动效会随界面和操作直接触发。导航文字、配置详情、连接状态、速率、通知及各页内容使用各自的效果。左上角应用标志使用 Metallic Paint，右上角的外观按钮使用静态图标。 [React Bits 组件](https://reactbits.dev/c/components) · [动画](https://reactbits.dev/c/animations) · [微交互](https://reactbits.dev/c/micro) · [文字动效](https://reactbits.dev/c/text-animations)

首页的网络设置、代理模式、下载速率和上传速率四张卡片随指针轻微倾斜。连接期间切换页面，流量图会继续采样，保留最近 36 个数据点。透明度为 100% 时，配置卡片关闭反射和倾斜，保留细边框。

「连接」页支持按开始时间、总流量、上传量、下载量或上下行速率升降序排列。实时速率按同一条连接的两次采样差计算，新连接暂时显示「—」。点击表头排序，再点同一列反向排序。排序覆盖当前筛选的全部连接，左右滚动时始终显示目标。

在「明细」菜单中切换到按目标、规则、出口或协议汇总，按流量或连接数排序。点汇总表的分组名称可查看这组连接，再点筛选标签可返回分组。点目标可以检查来源、地址、实际代理链和流量。暂停按钮会固定当前画面便于逐条查看，后台继续采样，恢复刷新后显示最新状态。筛选或暂停时隐藏「关闭全部」，避免误断其他连接。

在有搜索框的列表中按 ⌘F 可聚焦并选中关键词。按 Esc 清空搜索，再按一次可移出焦点。

主页连接和断开按钮只使用玻璃材质。导入新配置或从首页启动代理成功时，主题色波纹从操作按钮向全屏展开。点击、滚动或按键可立即结束波纹。开启「减弱动态效果」或系统不支持该动效时，直接显示结果。

「外观 → 界面字体」内置 30 款离线字体，含 9 款中文字体、21 款拉丁字体，支持预览和恢复系统字体。拉丁字体搭配中文回退字体，配置编辑器保留等宽排版。字体许可位于应用包的 `Contents/Resources/FontLicenses`。

## 代理与配置

配置列表使用 React Bits Reflective Card。卡片显示实际配置与订阅信息，反射使用随包提供的离线光影素材，摄像头关闭。卡片材质也跟随全局玻璃透明度。

点卡片上的图钉置顶常用配置，点名称旁的铅笔重命名，按回车保存或 Esc 取消。搜索只匹配配置名称。筛选「需留意」可以查看已到期、7 天内到期或剩余流量不超过 10% 的订阅。同步后使用服务商返回的最新信息。

在 macOS 的「配置 → 导入配置」中可使用 HTTPS 订阅、本地文件或粘贴文本。支持 Clash / Mihomo YAML 与 JSON、节点数组、逐行分享链接及其 Base64 编码，也能读取 gzip、zlib 和使用 Age 加密的配置。单份文件及解压后的内容上限为 4 MiB。加密订阅需要在「加密订阅」中填写 Age 私钥。

订阅请求固定使用 `mihomo/1.19.35`，整次下载有 20 秒时限。未连接时直接请求，已连接时通过当前 mixed 端口，localhost 除外。两端共享正文解析，先处理字符编码、压缩和 Base64，再识别 YAML、JSON 和节点列表。分享链接经 Mihomo 转换，候选配置应用本机限制后再校验。

更新订阅时，下载、解析或覆写校验失败的配置保留上次可用内容。批量更新会分别处理每份订阅。服务商返回网页、空节点列表或不完整的 HTTP 206 响应时，应用不会用这些响应覆盖当前订阅。

- 代理页支持离线查看配置中的节点。分组可使用 `include-all`、`include-all-proxies` 或 `include-all-providers` 扩展成员。远程提供者需要由 Mihomo 下载，在线时以 Mihomo 返回的策略组为准。
- 在 macOS 上，未连接时也可点击节点右侧的仪表图标测速，或点击组标题旁的「一键测速」。测试使用当前配置及覆写中的本地节点和内联节点，不开启系统代理、TUN 或本地代理端口。尚未下载的远程节点需要连接后加载。整组和单节点测速共用 20 个并发名额。
- 手动组支持离线预选，点节点后会由本地内核确认成员关系，再写入这份配置的选择记录。需要在线加载的远程节点请在连接后选择。
- 点星标收藏常用节点。每个策略组都可按延迟排列、只看收藏或列出失败节点。选择「收藏」后可单独测速，失败项可批量重测。点「最快」切换到当前视图内有成功测速结果的最低延迟代理，直连、拒绝和子策略组会被排除。
- 在「配置」点远程订阅右侧的链接图标，填写新地址后点「保存并同步」。新订阅通过校验后才替换旧内容。更新当前配置时，如生效内容有变化，应用会重新连接。
- 连接后打开「配置 → 运行配置」，点「显示运行配置」核对内核使用的 YAML。点「检查」定位字段。请勿分享含密钥的配置或剪贴板内容。
- 在配置页打开「查看配置」可检查订阅或生效 YAML。打开「配置覆写」可设置 DNS、IPv6、TCP 并发、嗅探、TUN MTU、前置规则及高级 YAML。覆写以订阅为底稿，显式字段在高级 YAML 之后应用，前置规则放在最前。保存和更新订阅时会校验覆写后的配置。
- 如果系统代理和 TUN 都未启用，首次连接会让你选择接管方式。仅开放本地端口时，需在其他应用中手动填写首页显示的 HTTP 或 SOCKS 地址。
- 每份配置单独记住手选节点。对于从节点列表生成的策略组和兼容的单组兜底配置，未手选时启动会在 3 秒内分两批测试最多 6 个候选节点，优先使用能成功响应的节点。

### 节点频繁超时

不同网站都在连接同一个代理服务器时超时，可以在「代理」页测速换线。若希望手动选择组也能恢复，在「节点故障切换」里选择一个有至少两个普通代理节点的手动组，例如 `PROXY`。每份配置可以指定一组，选择「按配置」恢复默认策略。Mihomo 的自动测速、故障转移和负载均衡组继续按原规则运行。

20 秒内两个独立 TCP 连接连续出现超时、连接被拒绝、复位或不可达时，下一次拨号尝试同组其他可用代理。成功后仅切换本次会话，30 秒内避免再次切换。不会将故障流量切到直连，不会改写手选记录，也不会迁移已经建立的连接。若所有节点都不可达，请检查本地网络和服务商状态。

## macOS TUN 服务

首次启用 TUN 时，按系统提示授权安装服务。也可以在「设置 → 网络 → TUN 服务」提前安装。服务使用 [launchd 的按需启动机制](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/CreatingLaunchdJobs.html)，不保存密码。服务空闲时退出，下次连接时按需唤起。启用系统代理可能单独触发 macOS 的网络设置授权。

如果旧版在授权后仍提示安装失败，请安装最新统一版，重新启用 TUN，或前往「设置 → 网络 → TUN 服务」点「修复」。新版先校验模板，再为当前用户生成启动配置，并确认监听进程和专用套接字就绪。若系统确实要求后台权限，点击应用中的「打开系统设置」按提示允许后台运行。取消授权会保留当前连接和设置。

若其他代理已使用相同的虚拟网卡地址段，请先关闭它的 TUN。只开本地端口或系统代理时，检测到其他虚拟网卡占用 Fake-IP 地址段会临时使用 redir-host，保留订阅里的 DNS 上游和规则。

安装的程序在 `/Library/PrivilegedHelperTools/com.liquidglassproxy.apple.tun`，启动配置在 `/Library/LaunchDaemons/com.liquidglassproxy.apple.tun.plist`。服务验证登录用户和适配器签名，按需创建虚拟网卡并将文件描述符传给普通用户权限的 Mihomo。订阅内容、节点密钥和代理控制器都在用户进程中处理。连接断开后释放网卡与临时 DNS。从旧版 Concord 服务升级或更换辅助程序后，启用 TUN 时会提示管理员授权修复。删除应用前，可在同一处卸载服务。

## macOS 安装包

在 macOS 上使用 Xcode Command Line Tools、系统 Python 3、Node.js、pnpm 和 Go 构建。打包时会将固定版本的 Finder 布局工具装到临时目录。以下命令从仓库根目录执行，生成的通用安装包位于 `apple/artifacts/`，支持 Apple 芯片和 Intel Mac（macOS 13 及以上）。

```bash
./apple/scripts/build-mac.sh
```

从仓库根目录可以运行 macOS 回归测试。脚本使用合成订阅、本地回环节点和模拟 GitHub 响应，覆盖订阅解析、测速、自动选线、安装包校验和界面数据处理。测试脚本直接从锁定的 Go 模块构建当前架构的 Mihomo，使用本地 HTTP 和 SOCKS5 请求检查实际出口、切换模式、失败回滚及控制器鉴权。

```bash
pnpm --dir apple/web install --frozen-lockfile
./apple/scripts/test-mac.sh
```

打开 DMG，将 `Lgclash.app` 拖入「应用程序」。导入配置后可启动本地代理。在「设置」中启用系统代理时，macOS 会要求授权。内置 GeoIP、GeoSite 和 Country 数据随应用安装。

默认构建使用本地临时签名。仅需本机架构时，设置 `MAC_ARCHS=arm64` 或 `MAC_ARCHS=x86_64`。要生成经过 Apple 公证的通用安装包，通过 `APPLE_SIGN_IDENTITY` 指定 Developer ID Application 证书，通过 `APPLE_NOTARY_PROFILE` 指定 `notarytool` 钥匙串配置，再运行 `./apple/scripts/build-mac.sh --distribution`。该模式会验证签名团队、公证结果和装订票据，并执行 Gatekeeper 评估。[Apple 的 macOS 分发说明](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)

两个平台的版本同步、签名和打包见 [统一发布说明](../docs/releases.md)。

## iOS 构建

安装完整 Xcode 和 iOS SDK，并准备 Node.js、pnpm、Go、Rust、CMake 和 XcodeGen。构建脚本会准备内核及 Xcode 工程。模拟器可用于检查界面；VPN 连接需要签名后的 iPhone 或 iPad。

```bash
./apple/ios/build.sh unsigned
./apple/ios/build.sh simulator
```

真机签名需要为宿主应用和 Packet Tunnel 扩展启用 Network Extensions，并为两者配置相同的 App Group。如果账号内的标识不同，可同时设置 `IOS_BUNDLE_ID` 和 `IOS_APP_GROUP`。签名打包时设置 `DEVELOPMENT_TEAM`。设置 `EXPORT_OPTIONS_PLIST` 可在归档后导出 IPA。 [Apple 的网络扩展配置说明](https://developer.apple.com/documentation/xcode/configuring-network-extensions/)

```bash
DEVELOPMENT_TEAM=你的团队ID EXPORT_OPTIONS_PLIST=/path/to/ExportOptions.plist \
  ./apple/ios/build.sh archive
```

归档和导出产物位于 `apple/ios/build/`。iOS 最低系统版本为 16.4。

## 界面预览

```bash
pnpm --dir apple/web install --frozen-lockfile
pnpm --dir apple/web dev
```

浏览器预览支持本地 YAML、离线规则和外观切换。订阅下载、节点测速和代理连接需要原生应用。
