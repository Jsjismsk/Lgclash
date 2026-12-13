# Android 开发与验证

面向 Android ARM64，使用 Tauri 2、React 19、Vite、Tailwind CSS v4 和 Liquid Glass UI。Android 前台服务负责 VPN，Rust Concord 内核负责分流。当前浏览器和桌面端可以预览界面，代理能力只在 Android 应用中启用。

## 在 macOS 构建

使用 mise 安装项目工具。构建 Concord 需要 CMake，可执行 `brew install cmake`。Android SDK 需包含 Platform 37、Build Tools 37、Platform Tools 和 NDK 29.0.14206865。当前工作区已生成 Android 工程，原生代码位于 `src-tauri/gen/android/app/src/main`，请保留该目录。

```sh
mise install
mise exec -- pnpm install --frozen-lockfile
mise exec -- rustup target add aarch64-linux-android
export ANDROID_HOME="$HOME/Library/Android/sdk"
export NDK_HOME="$ANDROID_HOME/ndk/29.0.14206865"
mise exec -- pnpm android:apk
```

这会生成 Concord 动态库、JNI 桥和配置辅助 AAR，随后构建 ARM64 调试 APK。签名使用本机的 Android 调试密钥。连接测试设备后安装。

```sh
"$ANDROID_HOME/platform-tools/adb" install -r src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk
```

## 构建发布包

沿用上述 Android 环境，设置 `LSCLA_SIGNING_DIR` 指向项目外的签名目录，默认使用 `~/.android/lscla-release`。目录中应有别名为 `lscla` 的 PKCS#12 密钥库 `release.p12` 和仅供当前用户读取的 `store.pass`。请将两者安全备份，更新应用需要相同的签名密钥。

```sh
mise exec -- pnpm android:release
```

该命令会重建内核和前端、检查 APK 内置数据库和对齐方式、签名并验证。APK 和 SHA-256 校验文件生成在 `src-tauri/gen/android/app/build/outputs/apk/universal/release/`。发布时附上 [第三方许可说明](../THIRD_PARTY_NOTICES.txt)。

## 本地验证

- `mise exec -- pnpm dev` 在 <http://localhost:1420> 预览四个页面。
- `mise exec -- pnpm build` 检查前端类型并构建静态资源。
- `mise exec -- pnpm test:core` 运行 Go 竞态测试，覆盖订阅识别、配置适配、资源下载和保留的 Mihomo 行为回归。Concord 分流需另用 Android 测试。
- `mise exec -- pnpm android:core` 构建配置辅助 AAR、Concord 和 JNI 桥。随后运行 `mise exec -- pnpm tauri android dev` 进行设备调试。

### Android 内核与 JNI

[构建脚本](../scripts/build-concord-android.sh) 检查 Concord 提交 `b7828ab388e230a3cb85219d937a35a52be93cb7`，使用锁定的 Cargo 依赖编译 `libconcord.so`，再编译 C JNI 桥。两个 ARM64 动态库进入 Android 的 `jniLibs/arm64-v8a`，脚本检查 ELF LOAD 段满足 16 KiB 对齐。源码默认缓存在 `${XDG_CACHE_HOME:-$HOME/.cache}/lgclash/concord`，可通过 `LGCLASH_CONCORD_CACHE` 指定缓存目录，也可用 `LGCLASH_CONCORD_SOURCE` 提供同一提交的干净工作树。

[ConcordHost](../src-tauri/gen/android/app/src/main/java/com/liquidglassproxy/client/ConcordHost.kt) 通过 C ABI 发送 JSON-RPC，独立会话接收流量、连接和 DNS 事件。Android 负责创建 VPN 接口、路由和应用访问控制，再将文件描述符副本交由 Concord 接管。兼容性 AAR 只绑定配置转换、选项、网络计划与资源辅助函数。可选的 Tailscale 动态库未随 APK 打包。

请求页从 Android 10 起支持来源应用图标。用独立测试应用在 VPN 内发起 TCP、UDP、系统代查和本机 DNS 监听请求，检查名称、包名、UID 和图标。系统、共享或不可见应用保留可用的 UID 和连接地址。切换应用、暂停刷新、清空或覆盖旧记录时，晚到的结果只能更新同一条记录。

验证 DNS 历史时，用本地 DNS 服务返回不同应答，检查打开日志时还能看到当时的地址。对来源应用的关联由 Concord 提供的查询 ID 和 Android 的连接 UID 决定。多个 UID 对应同一查询时应用归属未知。Fake-IP、IPv6 和系统 DNS 的实时行为需用运行 Concord 的 Android 验证。Go 的 [dns_log_test.go](../mobile-core/dns_log_test.go) 和 [vpn_fakeip_test.go](../mobile-core/vpn_fakeip_test.go) 仍保留旧版内核的回归用例。

备份格式使用 PBKDF2-HMAC-SHA256 派生密钥和 AES-256-GCM，文件头参与认证。恢复时先验证候选配置并写入临时目录，最后提交配置索引。明文负载上限为 16 MiB，最多 64 份配置。请使用临时空设备验证恢复、取消、密码错误及文件损坏。备份的 JVM 单元测试位于 `src-tauri/gen/android/app/src/test`。

`@/` 指向 `src/`。玻璃控件来自 `src/components/liquid-glass/`。底栏使用 GlassTabs，切换页面时保留订阅草稿和滚动位置。策略组通过 UI SDK Accordion 展开，每组共用一块 Liquid Glass 的 GlassLayer，内部仅渲染可见节点和少量缓冲行。设置页用平面分组列表。样式约定位于 [design.md](../design.md)。

主页和取色预览共用 React Bits [Strands](../src/components/Strands.jsx)。点按光球可触发脉冲，连接后光带起伏和速度增加。切到后台或滚出视口时暂停绘制，系统开启减少动态效果时静止，WebGL2 不可用时显示同色系静态图形。

[AnimatedContent](../src/components/AnimatedContent.tsx) 改编自 React Bits 的挂载动画。四个主页面、详情页及返回列表时，Web Animations API 让可见组件从下方依次上移淡入。底栏和全局背景保持挂载。开启系统减少动态效果后，页面直接显示。

策略组展开时，[AnimatedList](../src/components/AnimatedList.tsx) 使用 React Bits 的 `pop` 弹入效果。列表复用策略组的玻璃背景和现有节点按钮，只渲染可见行及附近的节点。滚动时新进入的行单独弹入，大幅跳转直接显示目标。切换节点和更新延迟不会重播列表动画。

每次进入主页时，[MetallicPaint](../src/components/MetallicPaint.tsx) 在透明图标上播放一次金属反射，1.6 秒后移除动画画布。返回主页时复用同一个 128 × 128 的 WebGL2 渲染器和图标遮罩。其他页面的文字标题使用 React Bits 的 `WarpText-JS-CSS`，共用一个 OGL 渲染器。没有 WebGL2 时，主页显示原图，文字标题改用 CSS 动画。

关于页的 [LogoLoop](../src/components/LogoLoop.tsx) 和下方的 GlassCard 共用本地 SVG 图标。仓库路径在 [repositories.json](../src/repositories.json) 中维护，Rust 端也用这份清单校验外链，再由 Android 交给系统浏览器。

[背景目录](../src/theme/catalog.ts) 收录 [React Bits 免费背景](https://github.com/DavidHDev/react-bits/tree/c58b18c20c0ef0e22a22b01fec3ae2ff59f5d5e3/src/content/Backgrounds) 中无需图片素材的 67 款。GridDistortion 依赖图片，未收录。GridMotion 用主题渐变色块，GridScan 已移除摄像头与远程模型加载。图库分帧加载进入视口的预览，共用 WebGL 上下文。首帧合成前显示 LatticeLoader，离屏即暂停并保留已绘制的画面，退出主题页统一释放。关闭动效后保留按当前配色绘制的第一帧。

[配色映射](../src/theme/effects.tsx) 将主色、辅助色和明暗模式传入组件。支持可变色带的组件接收完整色板，固定色位的组件按顺序取样。只有一种颜色时，程序按需补充同色系的高光和阴影。DotGrid 支持 Canvas 2D。AeroShards 和 ShapeWaves 优先使用 WebGPU，不可用时切换到 [Canvas 兼容动画](../src/theme/CanvasScene.tsx)。依赖 WebGL2 的背景在缺少支持时显示静态预览帧。

配置导入和自定义资源的「下载并保存」使用 `GlassActionButton`。内置资源的更新与切换使用 shadcn Button，在请求期间原位转圈，成功后显示对勾。配置行和顶部按钮组在原位播放相同的转圈与画勾动效，批量更新按 Android 返回的失败 ID 分别显示结果。保存成功时按钮变绿并画勾，gatherPage 从按钮中心播放全屏波纹。仅失败时使用 GlassToast。系统开启减少动态效果时，等待图标改用呼吸动画。

配置行的「⋯」和配置覆写使用 [shadcn/ui](../src/components/ui)。弹层通过 Portal 挂载到 body，从这里继承 `--glass-surface-alpha`。在[配置控件样式](../src/profile-controls.css)里，折叠分组展开时一次完成布局，后续动画只改变位移和不透明度。

设置首页和十个功能子页共用 [shadcn 控件](../src/SettingControls.tsx) 和[设置样式](../src/settings.css)。页面样式限定在 `.settings-ui`，弹层使用 `.settings-popup`。关于页和保存按钮保留玻璃效果。主题缩略图右上角使用 shadcn Badge，文字通过 CSS 位移缓慢往返，离屏暂停。

`components.json` 已注册 `@react-bits`。如需在另一台机器上通过 Codex 检索组件，可运行 `codex mcp add shadcn -- npx shadcn@latest mcp` 并重启 Codex。构建应用无需启动 MCP 服务。

### 控制中心快捷开关

[ProxyTileService](../src-tauri/gen/android/app/src/main/java/com/liquidglassproxy/client/ProxyTileService.kt) 使用 Android 的[快捷设置磁贴](https://developer.android.com/develop/ui/views/quicksettings-tiles)标准监听模式，只在系统监听期间订阅连接状态。只有持有 `BIND_QUICK_SETTINGS_TILE` 的系统组件能绑定服务。Android 13 及以上支持从「设置 → 常规」发起系统添加确认，旧系统可在快捷设置编辑页手动添加。

点击磁贴后，[ProxyRuntime](../src-tauri/gen/android/app/src/main/java/com/liquidglassproxy/client/ProxyRuntime.kt) 在已有的串行队列上读取配置与流量历史，沿用同一个 VPN 会话和前台服务。已授权时可以直接启动。需要[系统 VPN 授权](https://developer.android.com/develop/connectivity/vpn)或系统要求应用位于前台时，由私有的 `TileConsentActivity` 处理。Android 14 及以上通过不可变的 `PendingIntent` 启动该页面。应用内的 WebView 通过 `proxychange` 事件刷新可见页面。

在 Android 上，[Tauri 入口](../src-tauri/src/lib.rs) 拦截最后一个窗口销毁时的隐式退出请求，避免连带终止 VPN 前台服务。系统重新创建 Activity 时，按原窗口配置为它创建新的 WebView。需要界面的插件命令使用当前调用窗口的 Activity。断开后没有额外的常驻服务，Android 可回收空闲进程。

验证冷启动时，先选中非默认的配置和节点，授权后断开，从最近任务划掉应用，确认没有应用进程。若空闲进程仍在，可在专用测试设备上执行 `adb shell am kill com.liquidglassproxy.client`。点击系统磁贴，检查 VPN 前台服务和隧道已建立，且系统没有启动 `MainActivity`。再打开应用核对配置、节点和连接状态。连接期间再次划掉应用并重新打开，检查连接持续时间、主页开关和授权弹窗。还应覆盖首次拒绝授权、授权撤销、空配置、通知栏断开和连续点击。

### Android 渲染与测试

Android 清单显式启用[窗口硬件加速](https://developer.android.com/develop/ui/views/graphics/hardware-accel)。可以用 `adb shell dumpsys window windows` 核对应用窗口的 `HARDWARE_ACCELERATED` 标记，用 `adb shell dumpsys gfxinfo com.liquidglassproxy.client` 查看 HWUI 渲染管线。另在 WebView 内检查实际背景画布所用的图形上下文。[WebView 的硬件绘制](https://chromium.googlesource.com/chromium/src/+/main/android_webview/docs/software_draw_deprecated.md)仍需要主线程执行脚本、测量布局和准备纹理。

性能对照应固定设备、分辨率、刷新率、订阅状态与点按间隔。用 `adb shell dumpsys gfxinfo com.liquidglassproxy.client reset` 清零，切换四页后用 `adb shell dumpsys gfxinfo com.liquidglassproxy.client framestats` 记录耗时。用 Perfetto 对照 SurfaceFlinger 的实际呈现时间，分别检查点按首帧、连续动画帧和长帧数。整段测试的总帧数受页面内容和空闲时间影响。

启动滑块静置时只在文字上缓慢扫光。检查拖动流畅度时应分别记录短拖回弹和滑到底确认的帧间隔。切换代理模式时滑块或断开按钮应保持原亮度，选节点时观察「测试延迟」，同步一份配置时观察其他配置行。点「更多」后当前配置名应始终可见。

[Concord 源码与许可证](https://github.com/concord-net/concord/tree/b7828ab388e230a3cb85219d937a35a52be93cb7) · [Mihomo 兼容代码的来源](https://github.com/MetaCubeX/mihomo/tree/v1.19.35) · [Tauri Android 环境配置](https://v2.tauri.app/start/prerequisites/#android)

## 主题与背景

进入「设置 → 主题」，修改会立即生效并保存在本机。默认跟随系统明暗，使用七色光带和点阵背景。也可以固定为浅色或深色。

- 字体选择和字号随主题保存并参与备份。字号从 85% 到 130%，每档 5%。旧备份缺少这两项时使用系统字体和 100% 字号。
- [字体目录](../src/theme/fonts.ts) 使用本地 WOFF2 字库。选择器只加载预览字样，选中后加载对应的常规字重子集，未收录的字符回退到系统字体。来源、版权和授权见 [font-licenses.txt](../public/font-licenses.txt)。
- 主题色可保留 1 至 7 种。点选色样，再点右侧色值打开取色卡片。用色相条选色，在二维面板调整饱和度和明度，也可以直接输入六位 HEX。点「应用」保存，点「取消」或返回放弃本次编辑。减号移除当前色，加号补入一个未使用的默认色。
- 横向拖动色样调整顺序，第一格是主色。键盘可用 Alt 加左右方向键排序。选中辅助色后点「设为主色」，它会移到最前面。升级时，旧版自定义色会保留为主色。主页光带使用整套配色，文字和按钮会根据底色调整明度。
- 安卓桌面、启动画面和「关于」使用固定的彩色玻璃中继环，保留透明背景。桌面底色由系统启动器决定。
- 图库直接列出全部背景、纯色和相册选项。图库上方可调整背景强度或关闭动效。系统开启减少动态效果时使用静态画面。
- 相册选图通过系统选择器完成。应用只在本机保留一份压缩副本，不上传图片。更换图片会覆盖副本，移除图片不会删除相册原图。「恢复默认」保留图片供下次选用。

### 更新内嵌字体

常规构建直接使用仓库中的 WOFF2 文件。仅在替换字库时，需要在独立 Python 环境中安装 `fonttools==4.69.1` 和 `brotli==1.2.1`。从授权说明中的上游项目取得原始字体，使用字体目录中的键名生成正文和预览文件。例如，重新生成文楷的命令为

```sh
python3 scripts/subset-font.py kai /path/to/LXGWWenKai-Regular.ttf
```

脚本保留常用汉字、源码中的汉字和常用标点，并为衍生字体重新命名。替换来源或版本时，请同步更新 `public/font-licenses.txt`。

## 管理配置

- 订阅下载依次尝试 `mihomo/1.19.35`、`Clash.Meta` 和 `Clash`。格式或原始配置校验失败时可以换 UA 重试。接受 HTTPS 跳转、gzip／zlib、本地解码的 UTF-8／UTF-16 和可识别的响应编码。确认内容是配置或节点列表后，合并应用设置并交给 Concord 校验。单次同步失败会保留原记录及当前连接。
- 兼容路径参考了 FlClash 的 YAML 校验与节点转换，以及 Clash Verge Rev 的格式识别和流量元数据处理。 [FlClash 校验与转换](https://github.com/concord-net/FlClash/blob/3a209900f81149df978c3daa5052bc05b38975d1/lib/core/controller.dart#L86-L115) · [Clash Verge Rev 订阅识别](https://github.com/clash-verge-rev/clash-verge-rev/blob/56cae8e98621e87ea6c37953521162d9b1414790/crates/clash-verge-subscription/src/lib.rs#L27-L68)

- 可以保存多份订阅。新增后自动启用，重复添加同一链接会更新并启用对应配置。自定义名称写入原来的 `name` 字段，留空时优先沿用原名，新配置使用订阅域名。名称不参与 ID、URL 和文件目录的匹配。剪贴板只在用户点击「粘贴」时读取。
- 导入和同步时，[SubscriptionInfo](../src-tauri/gen/android/app/src/main/java/com/liquidglassproxy/client/SubscriptionInfo.kt) 读取本次请求中最后一个 `Subscription-Userinfo` 响应头。按总量扣除上传和下载计算剩余百分比，接受秒或毫秒格式的 `expire`，只显示 2000 至 2099 年的到期时间。上述两项独立解析，成功同步后缺失的字段会清除，失败时保留上次的数据。[CometDial](../src/components/CometDial.tsx) 显示根据服务商数据算出的余量，与本机流量统计相互独立。
- 运行中通过 Concord 的只读校验和检查接口读取候选配置，校验通过后以原前台服务重建连接，启动失败时恢复原配置并尝试重新连接。点每一行的同步按钮单独更新，点顶部同步按钮更新全部。每份配置下载和校验成功后才替换本地副本。更新失败会保留原配置。
- 行尾菜单提供「配置覆写」「查看原文」和「删除配置」。删除当前配置后自动启用列表中的第一份，删完最后一份后隐藏代理页。配置和订阅链接保存在应用私有的 `noBackupFilesDir`，未额外加密。原文可能含密钥，请勿分享。
- 策略组按 YAML 顺序显示。配置中的 HTTPS 图标会在显示相应组时按需加载，加载失败或未指定时显示组类型图标。

## 配置覆写与 TUN

- [配置覆写页](../src/ProfileOverridePanel.tsx) 使用稳定的订阅 ID。覆写与订阅原文分开保存，配置摘要中的覆写信息仅包含启用状态和版本号。更新、恢复备份时先校验订阅和覆写，校验失败会保留原记录。修改覆写后刷新离线策略组并清空前端测速缓存。
- [合并实现](../mobile-core/overrides.go) 按订阅、单份 YAML、已勾选的单项顺序合并。关闭该配置的覆写时，已保存的草稿不参与合并。映射按键递归合并，序列和标量替换，保留域名策略顺序。局域网直连在规则模式下前置私有地址规则，单份 YAML 显式替换规则列表时以新列表为准。单份配置的前置规则插入最终列表头部。
- YAML 上限 128 KiB。可写 `ipv6`、`tcp-concurrent`、`tun.mtu`、`dns`、`sniffer`、`hosts`、`rules`、`sub-rules`、`proxies`、`proxy-groups`、`proxy-providers` 和 `rule-providers`。端口、控制器、DNS 监听和其他 TUN 参数由应用管理。覆写中的凭据与原文一样需要妥善保管。
- 旧版全局覆写会被忽略，原有逐配置覆写继续生效。未设置 `tun.mtu` 时使用 1500。DNS 劫持只在 TUN、内置 DNS 和劫持开关同时开启时生效。

## 统一延迟

在「代理」展开策略组后点「测试延迟」可测试组内的可用选项，点节点右侧波形或毫秒数可单独测试。Concord 延迟测试目标为 `https://www.gstatic.com/generate_204`，单节点默认超时 5 秒，可在高级配置中改为 3、10 或 15 秒，最多同时测试 8 个。结果按完成顺序更新，停止时保留已返回的结果。未启动 VPN 时可测试本地配置中的节点，远程提供器的节点请在启动代理后测试。

VPN 使用单个 TUN，按配置决定是否同时接管 IPv6。内置两套 GeoSite 和 GeoIP 数据库，可在资源页离线切换。资源页在线更新使用 Concord 的专用回环出口。测试时可将普通规则设为 `MATCH,DIRECT`，核对数据库、校验和与重定向均经过指定节点，并验证断开时没有直连。订阅导入、订阅同步和配置指定的远程提供器使用各自的下载流程。详见 [内核说明](../mobile-core/README.md)。
