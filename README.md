# Liquid Glass Proxy

面向 Android ARM64，使用 Tauri 2、React 19、Vite、Tailwind CSS v4 和 Liquid Glass UI。Android 前台服务负责 VPN，Mihomo v1.19.35 负责分流。当前浏览器和桌面端可以预览界面，代理能力只在 Android 应用中启用。

从 [GitHub Releases](https://github.com/Jsjismsk/Lscla/releases) 获取签名 APK。旧调试包与发布包使用不同签名。如果 Android 提示签名冲突，先保存订阅链接，再卸载旧调试包并安装发布版。卸载会清除本机配置。

## 首次连接

1. 打开「配置」，粘贴可信来源的 HTTPS 链接，点「导入配置」。链接应直接返回完整的 Mihomo YAML，大小上限为 4 MiB。纯节点链接、Base64 节点列表需要先转换为 YAML。
2. 在「代理」选择规则、全局或直连模式。规则模式采用配置中的分流规则，全局模式采用 GLOBAL 组。使用远程节点提供器时，部分节点会在首次启动后出现。
3. 在「主页」点「启动代理」，同意 Android 的 VPN 请求。Android 13 及以上还会询问是否允许通知。授权后可从通知栏断开连接。
4. 在「设置」开启或关闭流量卡片，选择每 1、2 或 5 秒刷新。离开主页后暂停流量卡片采样。切入后台后暂停流量采样，连接由原生服务维持。

在「代理」点「测试延迟」可测试当前策略组的可用选项，点节点右侧波形或毫秒数可单独测试。使用 Mihomo 统一延迟，测试目标为 `https://www.gstatic.com/generate_204`，单节点超时 5 秒，最多同时测试 8 个。结果按完成顺序更新，停止时保留已返回的结果。未启动 VPN 时可测试本地配置中的节点，远程提供器的节点请在启动代理后测试。

当前保留一份配置。断开后可以更新、替换或删除。下载和校验成功后才切换到新配置。配置和源链接保存在应用私有的 `noBackupFilesDir`，未额外加密。请仅在可信设备上测试，避免在截图或日志中暴露带令牌的链接。

VPN 只接管其他应用的 IPv4 流量，IPv6 未启用。应用接管 TUN、监听端口和控制器等设置。内置 GeoSite 和国家级 GeoIP 数据库，常规规则校验无需额外访问 GitHub。显式使用 `geodata-mode: true` 的 GeoIP 规则、ASN 数据和远程提供器仍可能需要联网下载。详见 [内核说明](mobile-core/README.md)。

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

## 构建发布包

沿用上述 Android 环境，设置 `LSCLA_SIGNING_DIR` 指向项目外的签名目录，默认使用 `~/.android/lscla-release`。目录中应有别名为 `lscla` 的 PKCS#12 密钥库 `release.p12` 和仅供当前用户读取的 `store.pass`。请将两者安全备份，更新应用需要相同的签名密钥。

```sh
mise exec -- pnpm android:release
```

该命令会重建内核和前端、检查 APK 内置数据库和对齐方式、签名并验证。APK 和 SHA-256 校验文件生成在 `src-tauri/gen/android/app/build/outputs/apk/universal/release/`。发布时附上 [第三方许可说明](THIRD_PARTY_NOTICES.txt)。

## 开发与验证

- `mise exec -- pnpm dev` 在 <http://localhost:1420> 预览四个页面。
- `mise exec -- pnpm build` 检查前端类型并构建静态资源。
- `mise exec -- pnpm test:core` 使用与 Android 相同的内核补丁跑带竞态检测的 Go 测试。
- `mise exec -- pnpm android:core` 在修改 Go 源码后重新打包 AAR。随后运行 `mise exec -- pnpm tauri android dev` 进行设备调试。

`@/` 指向 `src/`。应用控件来自 `src/components/liquid-glass/`。切页时先淡出并卸载原页，再挂载并淡入目标页，保留订阅草稿和滚动位置。底栏使用 GlassTabs，代理节点在同一块 GlassButtonGroup 内连续滚动。策略组在 GlassDialog 中选择。样式约定位于 [design.md](design.md)。

性能对照应固定设备、分辨率、刷新率、订阅状态与点按间隔。用 `adb shell dumpsys gfxinfo com.liquidglassproxy.client reset` 清零，切换四页后用 `adb shell dumpsys gfxinfo com.liquidglassproxy.client framestats` 记录耗时。分别检查点按首帧、连续动画帧和长帧数。动画结束后应用会停止绘制，整段测试的总帧数受空闲时间影响。

[Mihomo 源码与许可证](https://github.com/MetaCubeX/mihomo/tree/v1.19.35) · [Tauri Android 环境配置](https://v2.tauri.app/start/prerequisites/#android)
