# Lgclash for Apple

Apple 版跟随 Android 端使用 React Bits Strands 连接仪表、环形刻度和 Liquid Glass 控件。macOS 使用侧栏，iPhone 使用底栏。配置、代理组、规则、实时连接和日志使用同一套 React 界面。用户可以从 HTTPS 订阅、文件或文本导入配置，原生应用还支持常见节点分享链接和 Base64 节点列表。可以切换规则、全局和直连模式，选择节点、测试延迟或关闭连接。

- `web/` 是共享界面。它复用 Android 端的 Strands 组件和应用标志。
- `macos/` 提供 AppKit、WKWebView 和独立的 Mihomo 内核进程。应用支持本地 HTTP / SOCKS 代理，以及经管理员授权的 macOS 系统代理。系统代理仅作用于遵循系统代理设置的应用。
- `ios/` 提供 UIKit、WKWebView 和 Network Extension 数据包隧道。安装到真机时，应用和扩展使用同一个 App Group，并分别签名。

## macOS 安装包

在 macOS 上使用 Xcode Command Line Tools、Node.js、pnpm、Go 构建。以下命令从仓库根目录执行，生成的通用安装包位于 `apple/artifacts/`，支持 Apple 芯片和 Intel Mac（macOS 13 及以上）。

```bash
./apple/scripts/build-mac.sh
```

打开 DMG，将 `Lgclash.app` 拖入「应用程序」。导入配置后可启动本地代理。在「设置」中启用系统代理时，macOS 会要求授权。内置 GeoIP、GeoSite 和 Country 数据随应用安装。

默认构建使用本地临时签名。对外分发时，可通过 `APPLE_SIGN_IDENTITY` 指定 Developer ID Application 证书，再通过 `APPLE_NOTARY_PROFILE` 指定 `notarytool` 的钥匙串配置来公证并装订 DMG。仅需本机架构时，设置 `MAC_ARCHS=arm64` 或 `MAC_ARCHS=x86_64`。 [Apple 的 macOS 分发说明](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)

## iOS 构建

安装完整 Xcode 和 iOS SDK，并准备 Node.js、pnpm、Go 和 XcodeGen。构建脚本会生成 Xcode 工程及 Go XCFramework。模拟器可用于检查界面；VPN 连接需要签名后的 iPhone 或 iPad。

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

浏览器预览支持本地配置、离线规则和主题。订阅下载、节点测速和代理连接需要原生应用。
