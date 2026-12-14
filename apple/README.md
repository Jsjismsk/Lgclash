# Lgclash for Apple

Apple 版使用与 Android 版同一修订的 Concord 内核。macOS 使用侧栏，iPhone 使用底栏，共享代理组、规则、连接、日志和 Liquid Glass 界面。原生应用沿用 Concord 和 FlClash 的配置验证、订阅转换和 Age 解密流程，支持 Clash 配置、节点数组、常见分享链接及 Base64 节点列表，并展示服务端提供的流量及到期信息。 [Concord](https://github.com/concord-net/concord) · [FlClash](https://github.com/concord-net/FlClash)

- `web/` 是共享界面，复用项目原有的 Strands 光球与应用标志。
- `macos/` 提供 AppKit、WKWebView 和独立 Concord 进程。应用支持本地 HTTP / SOCKS 代理、macOS 系统代理和 Concord TUN。系统代理作用于遵循系统代理设置的应用，TUN 通过虚拟网卡接管设备流量。
- `ios/` 提供 UIKit、WKWebView 和 Network Extension 数据包隧道。应用和扩展使用同一 App Group，真机安装需要分别签名。

## 外观

从侧栏「外观」或主界面右上角的调节按钮进入。玻璃透明度拖动时立即预览，停下后自动保存。概览使用 Strands 光球显示连接状态，并将流量、网络设置与代理模式分区排列。外观页可以创建 1–7 色的主题配色，第一位为主色，应用的玻璃材质、光标、仪表、动态背景、流量图和通知会随之更新。设置页可以随时切换简体中文或 English。

动态背景收录 67 款可无素材运行的 React Bits 效果。可见预览使用当前配色实时绘制，最多同时准备两张，等待时显示 Lattice Loader。已绘制的缩略图在当前外观页保留，滚动或筛选后可以继续使用。光标可切换玻璃指针、Glow Cursor、Ribbons、Target Cursor 和 Crosshair，页面、弹窗及菜单均显示所选自定义指针。原生文件选择器由 macOS 管理。 [React Bits 背景目录](https://reactbits.dev/c/backgrounds) · [React Bits 动画目录](https://reactbits.dev/c/animations)

## 界面动效

「外观 → 界面动效」可以按位置独立设置，包含 22 种 React Bits 效果。选择会保存到本机，首页右上角的外观按钮使用 Metallic Paint。 [React Bits 组件](https://reactbits.dev/c/components) · [动画](https://reactbits.dev/c/animations) · [微交互](https://reactbits.dev/c/micro) · [文字动效](https://reactbits.dev/c/text-animations)

- **文字**可用在页面标题、当前导航项、连接标题、实时速率和配置详情名称。效果包括 Shiny Text、Gradient Text、Echo Text、Depth Text、Glitch Text、Fold Text、Decrypted Text 和 Stroke Text。实时速率使用适合持续更新的光泽或渐变效果。
- **面板与控件**可设置给连接按钮、首页面板、配置卡片、策略组、实时连接、规则、日志、设置面板或主题配色区。效果包括 Border Glow、Electric Border、Star Border、Glare Hover、Spotlight Card、Click Spark、Magnet、Gradual Blur、Noise、Fade Content 和 Animated Content。
- **微交互**可分别设置给连接状态和通知，支持 Status Mark、Slosh Gauge 和 Warm Tooltip。

## 代理与配置

- 代理页支持离线查看配置中的节点。分组可使用 `include-all`、`include-all-proxies` 或 `include-all-providers` 扩展成员。远程提供者需要由 Concord 下载，在线时以 Concord 返回的策略组为准。
- 在配置页打开「查看配置」可检查订阅或生效 YAML。打开「配置覆写」可设置 DNS、IPv6、TCP 并发、嗅探、TUN MTU、前置规则及高级 YAML。覆写以订阅为底稿，显式字段在高级 YAML 之后应用，前置规则放在最前。保存和更新订阅时会校验覆写后的配置。
- 可以从首页或设置页启用 TUN。Mac 会在启动 TUN 会话时请求管理员授权。应用仅为本次会话临时启动 Concord 的 TUN 进程，关闭代理会结束该会话。

## macOS 安装包

在 macOS 上使用 Xcode Command Line Tools、Node.js、pnpm、Go、Rust 和 CMake 构建。以下命令从仓库根目录执行，生成的通用安装包位于 `apple/artifacts/`，支持 Apple 芯片和 Intel Mac（macOS 13 及以上）。

```bash
./apple/scripts/build-mac.sh
```

打开 DMG，将 `Lgclash.app` 拖入「应用程序」。导入配置后可启动本地代理。在「设置」中启用系统代理时，macOS 会要求授权。内置 GeoIP、GeoSite 和 Country 数据随应用安装。Concord 的可选 Tailscale 库需另行构建。

默认构建使用本地临时签名。对外分发时，可通过 `APPLE_SIGN_IDENTITY` 指定 Developer ID Application 证书，再通过 `APPLE_NOTARY_PROFILE` 指定 `notarytool` 的钥匙串配置来公证并装订 DMG。仅需本机架构时，设置 `MAC_ARCHS=arm64` 或 `MAC_ARCHS=x86_64`。 [Apple 的 macOS 分发说明](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)

Android 和 macOS 的标签、签名及发布隔离见 [双平台发布管理](../docs/releases.md)。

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
