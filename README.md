# Liquid Glass Proxy

首版面向 Android ARM64，使用 Tauri 2、React 19、Vite、Tailwind CSS v4 和 Liquid Glass UI。Android 前台服务负责 VPN，Mihomo v1.19.35 负责分流。当前浏览器和桌面端可以预览界面，代理能力只在 Android 应用中启用。

## 首次连接

1. 打开「配置」，粘贴可信来源的 HTTPS 链接，点「导入配置」。链接应直接返回完整的 Mihomo YAML，大小上限为 4 MiB。纯节点链接、Base64 节点列表需要先转换为 YAML。
2. 在「代理」选择规则、全局或直连模式。规则模式采用配置中的分流规则，全局模式采用 GLOBAL 组。使用远程节点提供器时，部分节点会在首次启动后出现。
3. 在「主页」点「启动代理」，同意 Android 的 VPN 请求。Android 13 及以上还会询问是否允许通知。授权后可从通知栏断开连接。
4. 在「设置」开启或关闭流量卡片，选择每 1、2 或 5 秒刷新。离开主页后暂停流量卡片采样。切入后台后暂停前端轮询，连接由原生服务维持。

当前保留一份配置。断开后可以更新、替换或删除。下载和校验成功后才切换到新配置。配置和源链接保存在应用私有的 `noBackupFilesDir`，未额外加密。请仅在可信设备上测试，避免在截图或日志中暴露带令牌的链接。

VPN 只接管其他应用的 IPv4 流量，IPv6 未启用。应用接管 TUN、监听端口和控制器等设置。GeoIP、GeoSite 或远程提供器可能需要额外下载。更详细的配置限制及测试方法见 [内核说明](mobile-core/README.md)。

## 在 macOS 构建

使用 mise 安装项目工具。Android SDK 需包含 Platform 37、Build Tools 37、Platform Tools 和 NDK 29.0.14206865。当前工作区已生成 Android 工程，原生代码位于 `src-tauri/gen/android/app/src/main`，请保留该目录。

```sh
mise install
mise exec -- pnpm install --frozen-lockfile
mise exec -- rustup target add aarch64-linux-android
export ANDROID_HOME="$HOME/Library/Android/sdk"
export NDK_HOME="$ANDROID_HOME/ndk/29.0.14206865"
mise exec -- pnpm android:apk
```

这会先生成 `mobilecore.aar`，随后构建 ARM64 调试 APK。签名使用本机的 Android 调试密钥。连接测试设备后安装。

```sh
"$ANDROID_HOME/platform-tools/adb" install -r src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk
```

## 开发与验证

- `mise exec -- pnpm dev` 在 <http://localhost:1420> 预览四个页面。
- `mise exec -- pnpm build` 检查前端类型并构建静态资源。
- `mise exec -- pnpm test:core` 使用与 Android 相同的内核补丁跑带竞态检测的 Go 测试。
- `mise exec -- pnpm android:core` 在修改 Go 源码后重新打包 AAR。随后运行 `mise exec -- pnpm tauri android dev` 进行设备调试。

`@/` 指向 `src/`。界面组件位于 `src/components/liquid-glass/`。应用按需加载次级页面，保留已访问页面的玻璃画布。性能测试应分别记录设备、分辨率和刷新率。在同一设备连续切换四页，结合 WebView 的帧间隔和 `adb shell dumpsys gfxinfo com.liquidglassproxy.client` 检查掉帧。

[Mihomo 源码与许可证](https://github.com/MetaCubeX/mihomo/tree/v1.19.35) · [Tauri Android 环境配置](https://v2.tauri.app/start/prerequisites/#android)
