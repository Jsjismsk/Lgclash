# Liquid Glass Proxy

面向 Android ARM64，使用 Tauri 2、React 19、Vite、Tailwind CSS v4 和 Liquid Glass UI。Android 前台服务负责 VPN，Mihomo v1.19.35 负责分流。当前浏览器和桌面端可以预览界面，代理能力只在 Android 应用中启用。

从 [GitHub Releases](https://github.com/Jsjismsk/Lscla/releases) 获取签名 APK。旧调试包与发布包使用不同签名。如果 Android 提示签名冲突，先保存订阅链接，再卸载旧调试包并安装发布版。卸载会清除本机配置。

## 首次连接

1. 在「配置」点右上角的加号，选择「从链接添加」，粘贴可信的 HTTPS 订阅链接。也可以从空白主页直接进入添加页。链接应返回完整的 Mihomo YAML，大小上限为 4 MiB。纯节点链接、Base64 节点列表需要先转换为 YAML。
2. 在主页切换规则、全局或直连模式。规则模式采用配置中的分流规则，全局模式使用 GLOBAL 策略组。
3. 添加配置后，底部导航会出现「代理」。展开策略组可查看节点名称和类型。手动组可点选节点，自动组遵循配置。部分远程提供器的节点需在启动后加载。
4. 在「主页」向右滑动「滑动启动代理」，同意 Android 的 VPN 请求。Android 13 及以上还会询问是否允许通知。可从主页或通知栏断开连接。
5. 「设置 → 常规」可以控制主页流量卡片及刷新频率。离开主页或切入后台后暂停流量采样，连接由原生服务维持。「关于」展示版本及项目地址。

## 实时请求

启动代理后，进入「设置 → 请求」。列表按记录写入时间倒序排列，点按一行可查看详情。

- **普通请求**按 TCP 连接和 UDP 会话记录。可以查看域名或 IP、端口、协议、来源、命中规则、代理链、状态及上下行流量。连接结束时保留持续时间和最终流量。同一连接里的多次 HTTP 请求会共用一条记录。
- **DNS 请求**展示发送给内置 DNS 的域名、查询类型、返回码、耗时，以及返回的 IP 和 CNAME。应用自行加密的 DNS 流量只显示外层连接。
- 搜索可按域名、地址、协议、规则、节点或 DNS 返回码筛选。向下滚动会暂停列表刷新，点「回到最新」恢复。右上角也可手动暂停或继续刷新。
- 普通和 DNS 记录各保留最近 300 条，仅存于本次 VPN 会话的内存。暂停刷新期间内核仍会记录。清空只影响当前分类的全部记录，包括搜索未命中的记录，不会断开连接。停止代理后两类记录都会清除。

## 主题与背景

进入「设置 → 主题」，修改会立即生效并保存在本机。默认跟随系统明暗，使用七色光带和点阵背景。也可以固定为浅色或深色。

- 主题色可保留 1 至 7 种。点选色样后，用取色器或六位十六进制色值编辑，旁边的光球会实时预览。减号移除当前色，加号补入一个未使用的默认色。
- 第一格是主色。选中辅助色后点「设为主色」，它会移到最前面。升级时，旧版自定义色会保留为主色。主页光带使用整套配色，文字和按钮会根据底色调整明度。
- 安卓桌面、启动画面和「关于」使用固定的彩色玻璃中继环，保留透明背景。桌面底色由系统启动器决定。
- 可选点阵、极光、丝绸、星河、光栅、流弦、虹彩、晨光、波纹、蜂巢这十款 React Bits 背景，也可选择纯色或相册图片。向下滚动可调整背景强度或关闭动效。系统开启减少动态效果时使用静态画面。
- 相册选图通过系统选择器完成。应用只在本机保留一份压缩副本，不上传图片。更换图片会覆盖副本，移除图片不会删除相册原图。「恢复默认」保留图片供下次选用。

## 管理配置

- 可以保存多份订阅。新增后自动启用，重复添加同一链接会更新并启用对应配置。点配置名称切换，节点选择独立保存。升级时沿用原有单份配置。
- 断开代理后可以修改配置。点每一行的同步按钮单独更新，点顶部同步按钮更新全部。每份配置下载和校验成功后才替换本地副本。更新失败会保留原配置。
- 行尾菜单提供「查看原文」和「删除配置」。删除当前配置后自动启用列表中的第一份，删完最后一份后隐藏代理页。配置和订阅链接保存在应用私有的 `noBackupFilesDir`，未额外加密。原文可能含密钥，请勿分享。
- 策略组按 YAML 顺序显示。配置中的 HTTPS 图标会在显示相应组时按需加载，加载失败或未指定时显示组类型图标。

## 统一延迟

在「代理」展开策略组后点「测试延迟」可测试组内的可用选项，点节点右侧波形或毫秒数可单独测试。使用 Mihomo 统一延迟，测试目标为 `https://www.gstatic.com/generate_204`，单节点超时 5 秒，最多同时测试 8 个。结果按完成顺序更新，停止时保留已返回的结果。未启动 VPN 时可测试本地配置中的节点，远程提供器的节点请在启动代理后测试。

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

`@/` 指向 `src/`。玻璃控件来自 `src/components/liquid-glass/`。底栏使用 GlassTabs，切换页面时保留订阅草稿和滚动位置。策略组用 GlassAccordion 展开，节点列表直接在组内滚动。设置页用平面分组列表。样式约定位于 [design.md](design.md)。

主页和取色预览共用 React Bits [Strands](src/components/Strands.jsx)。点按光球可触发脉冲，连接后光带起伏和速度增加。切到后台或滚出视口时暂停绘制，系统开启减少动态效果时静止，WebGL2 不可用时显示同色系静态图形。

[AnimatedContent](src/components/AnimatedContent.tsx) 改编自 React Bits 的挂载动画。四个主页面、详情页及返回列表时，GSAP 让可见组件从下方依次上移淡入。底栏和全局背景保持挂载。开启系统减少动态效果后，页面直接显示。

策略组展开时，[AnimatedList](src/components/AnimatedList.tsx) 使用 React Bits 的 `pop` 弹入效果。列表复用策略组的玻璃背景和现有节点按钮，只渲染可见行及附近的节点。滚动时新进入的行单独弹入，大幅跳转直接显示目标。切换节点和更新延迟不会重播列表动画。

主页面和详情页标题使用 React Bits 的 `WarpText-JS-CSS`，共用一个 OGL 渲染器，进入页面时播放折射动画，再恢复为原生文字。没有 WebGL2 时，标题改用 CSS 动画。

[背景配置](src/theme/effects.tsx) 按选择顺序映射到 React Bits 的 DotGrid、Aurora、Silk、Galaxy、GradientBlinds、LineWaves、Iridescence、LightRays、Waves 和 ShapeGrid。组件源码和预览帧都随应用分发。默认点阵支持 Canvas 2D，其余背景按需加载，无法创建 WebGL2 上下文的特效使用静态预览帧。

配置同步时，按钮使用 React Bits `LatticeLoader` 的圆点轨道动画。项目只保留图标部分，由 CSS 控制动画，按钮的 `aria-busy` 表示同步状态。

`components.json` 已注册 `@react-bits`。如需在另一台机器上通过 Codex 检索组件，可运行 `codex mcp add shadcn -- npx shadcn@latest mcp` 并重启 Codex。构建应用无需启动 MCP 服务。

性能对照应固定设备、分辨率、刷新率、订阅状态与点按间隔。用 `adb shell dumpsys gfxinfo com.liquidglassproxy.client reset` 清零，切换四页后用 `adb shell dumpsys gfxinfo com.liquidglassproxy.client framestats` 记录耗时。分别检查点按首帧、连续动画帧和长帧数。首页滑块有提示动画，整段测试的总帧数受页面内容和空闲时间影响。

回归点击闪烁时，先轻触滑块停止提示动画，再录屏并逐帧检查。切换代理模式时滑块或断开按钮应保持原亮度，选节点时观察「测试延迟」，同步一份配置时观察其他配置行。点「更多」后当前配置名应始终可见。

[Mihomo 源码与许可证](https://github.com/MetaCubeX/mihomo/tree/v1.19.35) · [Tauri Android 环境配置](https://v2.tauri.app/start/prerequisites/#android)
