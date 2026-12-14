# Lgclash for iPhone and iPad

iOS 16.4 起可用。应用使用 Apple 平台共用的 React 界面，并在独立的 Packet Tunnel 扩展内运行固定版本的 Concord。公开的 `NEPacketTunnelFlow` 通过本地数据报将 IP 封包交给 Concord 的用户态网络栈。运行信息经由系统的 VPN 扩展消息传回应用，启动配置通过 App Group 保存。[Concord b7828ab3](https://github.com/concord-net/concord/tree/b7828ab388e230a3cb85219d937a35a52be93cb7)

订阅与本地配置先使用 Android 版共用的解析器处理 YAML、节点列表和分享链接，再交由 Concord 校验。HTTPS 订阅支持常见的额度和配置名称响应头、gzip 和 zlib 文件，以及通过私钥导入的 age 加密配置。

## 本地构建

需要完整 Xcode 和 iOS SDK、Go 1.26、Rust 1.100 或更新版本、CMake、pnpm 及 XcodeGen。若已安装多个 Xcode，可以通过 `DEVELOPER_DIR` 指向目标版本。

```sh
brew install cmake xcodegen
rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios
./apple/ios/build.sh simulator  # 生成模拟器 .app，可检查界面
./apple/ios/build.sh unsigned   # 生成未签名真机构建
./apple/ios/build.sh project    # 生成可在 Xcode 打开的 LGClash.xcodeproj
```

构建脚本会生成 Concord 和 Go 配置辅助库的 XCFramework。Go 辅助库负责订阅和配置；流量由 Concord 处理。

真机连接需要为主应用、`.PacketTunnel` 扩展开通 Packet Tunnel Provider 权限，并为两个标识符关联同一个 App Group。可在 Xcode 中选择已有团队和签名配置，或传入团队及标识符来构建签名归档。`IOS_APP_GROUP` 默认使用 `group.$IOS_BUNDLE_ID`。[Apple 的网络扩展配置说明](https://developer.apple.com/documentation/xcode/configuring-network-extensions/)

```sh
DEVELOPMENT_TEAM=YOUR_TEAM_ID \
IOS_BUNDLE_ID=com.example.lgclash \
IOS_APP_GROUP=group.com.example.lgclash \
./apple/ios/build.sh archive
```

归档位于 `apple/ios/build/Lgclash.xcarchive`。可在 Xcode Organizer 中分发，或通过环境变量 `EXPORT_OPTIONS_PLIST` 将 `.ipa` 导出到 `apple/ios/build/export/`。已通过 macOS 测试 Concord 的原生消息接口与真实 DNS 封包往返。设备上的签名归档及系统 VPN 测试需要完整 Xcode 和签名身份。
