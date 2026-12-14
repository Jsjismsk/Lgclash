# Lgclash for iPhone and iPad

iOS 16.4 起可用。应用使用 Apple 平台共用的 React 界面，在独立的 Packet Tunnel 扩展内运行 Mihomo v1.19.35。`NEPacketTunnelFlow` 通过本地数据报交给 Mihomo 的用户态网络栈，运行数据经由系统的 VPN 扩展消息传回应用。应用和扩展通过 App Group 保存启动配置，设备的 VPN 开关控制连接生命周期。

## 本地构建

需要完整 Xcode、Go 1.26 或更新版本、项目所用的 pnpm 和 XcodeGen。若已安装多个 Xcode，可以通过 `DEVELOPER_DIR` 指向目标版本。

```sh
brew install xcodegen
./apple/ios/build.sh simulator  # 生成模拟器 .app，可检查界面
./apple/ios/build.sh unsigned   # 生成未签名真机构建
./apple/ios/build.sh project    # 生成可在 Xcode 打开的 LGClash.xcodeproj
```

真机连接需要为主应用、`.PacketTunnel` 扩展开通 Packet Tunnel Provider 权限，并为两个标识符关联同一个 App Group。请在已登录 Apple Developer 账户的 Xcode 里配置签名，或传入已有团队及标识符来构建签名归档。`IOS_APP_GROUP` 默认使用 `group.$IOS_BUNDLE_ID`。

```sh
DEVELOPMENT_TEAM=YOUR_TEAM_ID \
IOS_BUNDLE_ID=com.example.lgclash \
IOS_APP_GROUP=group.com.example.lgclash \
./apple/ios/build.sh archive
```

归档位于 `apple/ios/build/Lgclash.xcarchive`。可在 Xcode Organizer 中分发，或复制相应签名方式的 ExportOptions plist 并通过环境变量 `EXPORT_OPTIONS_PLIST` 传给同一命令，将 `.ipa` 导出到 `apple/ios/build/export/`。模拟器可预览界面，VPN 连通性请在已签名的 iPhone 或 iPad 上测试。

Apple 原生接口见 [NEPacketTunnelProvider](https://developer.apple.com/documentation/networkextension/nepackettunnelprovider) 和 [NETunnelProviderManager](https://developer.apple.com/documentation/networkextension/netunnelprovidermanager)。
