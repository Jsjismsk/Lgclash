# Android Mihomo 内核

在项目根目录安装 `mise.toml` 声明的 Go 和 JDK，并准备好 Android SDK 和 NDK r29。默认使用 `$HOME/Library/Android/sdk`，也可设置 `ANDROID_HOME` 和 `NDK_HOME`。

```sh
cd mobile-core
mise exec -- ./test.sh
mise exec -- go vet -tags=with_gvisor ./...
mise exec -- ./build-android.sh
```

默认生成 API 24 及以上的 ARM64 库，输出到 `src-tauri/gen/android/app/libs/mobilecore.aar`，由 Gradle 打包。需要同时支持 x86_64 模拟器时，使用 `MOBILE_TARGET=android/arm64,android/amd64 mise exec -- ./build-android.sh`，并为应用选择相应的 Rust 目标。

## 运行约定

- 一个进程只运行一个 Mihomo 实例。连接期间的候选配置在 Android 私有校验进程解析，通过后再重建连接。
- 接受含节点或提供器的 Mihomo YAML。提供器支持内联数据或 HTTPS，单次下载限制为 16 MiB。应用接管监听端口、控制器、证书信任、TUN 和运行模式。没有规则时使用 `MATCH,GLOBAL`。
- Android 使用同一条 `VpnService` 会话。`tunEnabled` 默认开启，`systemProxy` 默认关闭，至少开启一项。这两个开关和 `proxyPort` 均由应用管理。订阅和 YAML 无法增加监听端口。用户可在 DNS 表单单独指定本机 TCP/UDP 监听地址和非特权端口，停止代理时同步关闭。
- 启用 TUN 时，IPv4 使用 `172.19.0.1/30` 和虚拟 DNS `172.19.0.2`。启用 IPv6 后，同一接口增加 `fdfe:dcba:9876::1/126` 与 `::/0`，IPv6 DNS 地址为 `fdfe:dcba:9876::2`。关闭 IPv6 时不放行该地址族。MTU 默认 1500，可在 1280 到 9000 之间设置，Android 与 Go 使用同一值。Go 使用复制的文件描述符，Kotlin 保留原描述符。应用通过 `VpnService.protect` 保护外连套接字。
- Android 10 起可通过 [setHttpProxy](https://developer.android.com/reference/android/net/VpnService.Builder#setHttpProxy%28android.net.ProxyInfo%29) 为 VPN 内应用提供系统 HTTP 代理。启动前 `ReserveProxy` 先绑定 `127.0.0.1` 上的 TCP 端口（默认 7890，允许 1024–65535）。`Start` 使用 Mihomo 的 HTTP 和 CONNECT 处理器。Kotlin 在停止或启动失败时关闭 VPN 描述符并调用 `Stop`，回收 TUN、监听端口和客户端连接。访问控制限定 VPN 适用范围，本机其他应用仍可主动连接回环端口。
- 仅开启系统代理时，Android 用 `172.19.0.1/32` 建立会话，不添加默认路由或虚拟 DNS，允许两族流量使用原网络。Go 跳过 TUN 协议栈。应用可以忽略系统代理，系统 DNS 查询不会进入 TUN 请求日志。
- 代理组接口依照配置顺序返回可见的手动选择、自动选择、故障转移和负载均衡组，以及各组的图标、节点类型和当前选择。仅手动组支持选中节点。远程提供器的节点在启动时加载。流量统计以本次连接累计的字节数为准。
- `NetworkPlan` 为 Android 提供脱敏的接口参数，`ValidateNetwork` 在保存前校验合并结果，`ConfigureNetwork` 为下一次启动或离线测速传递同一份覆写。原订阅保持独立，离线策略组和在线连接均读取合并结果。访问控制由 Android 建立 VPN 时应用。内核只返回已注册提供器的名称、数量和类型，更新时由原提供器处理地址和凭据。
- `ProfileDefaults` 仅读取订阅中可展示的覆写字段，`NetworkPlan` 显示应用覆写和设备限制后的结果。每份配置可独立启用覆写。停用时保留草稿并按订阅运行。启用时先合并本配置 YAML，再应用逐项设置。旧版全局覆写不再参与合并。
- `ipv6` 默认开启，`dns.ipv6` 默认关闭。内置 DNS 默认开启，显式设置 `dns.enable: false` 时使用 Android 提供的 DNS。更换上游地址不会改变内置 DNS 开关。开启 TUN 和内置 DNS 后，DNS 劫持开关才会将其他地址的 53 端口查询一起交给内核。关闭 AAAA 时，Hosts 和 Fake-IP 也不返回 IPv6 记录。双栈 Fake-IP 未设置 IPv6 地址池时使用 `fc00:198:18::1/64`。
- Android 10 起，按 TUN、本机 HTTP 或 DNS 监听套接字的协议、源地址及目标地址异步识别 UID。DNS 预留最多 5 毫秒等待系统完成查找，包含解析耗时。普通转发无需等待。常规并发上限为 16，另为短时 DNS 套接字预留 4 个名额。系统返回的 UID 独立于包名保存。只有可见且能唯一归属的应用才显示名称、包名和图标。
- `UpdateResource("DNS", "")` 同步清空 Mihomo 主解析器、代理节点解析器、直连解析器及内核系统解析器的应答缓存。保留 FakeIP 映射、现有连接和请求记录。此操作只针对运行中的内核。
- 仅在 Mihomo 标记本次回答为 Fake-IP 时，写入记录会立即调度异步补查，分开保存虚拟地址和同期解析结果。优先复用有效缓存，缺失时按当时配置的 nameserver-policy、主解析和 fallback 补查。只使用原回答的最终域名和 A 或 AAAA 类型，不重放客户端的 EDNS，不写回解析缓存。并发上限为 8，重叠的相同问题合并。排队和查询共用从请求起算的 5 秒时限。读取日志不会触发补查，清空日志和停机都会取消在途任务。耗时和返回码对应应用最初收到的应答。
- 请求记录限当前 VPN 会话。普通与 DNS 两类各保留最近 300 条，停机时清空，仅保存在内存。普通记录按 TCP 连接或 UDP 会话计数，包含最终拨号失败，无法分辨同一连接内的多个 HTTP 请求。DNS 记录来自 TUN 转交内核的查询，回答仅展示 IP 和 CNAME。应用自行加密的 DNS 查询只能看到外层连接。
- `RequestLog(kind, revision)` 的分类为 `normal` 和 `dns`。首次传 0，之后使用该分类返回的版本号。未变化时仅返回状态、数量和版本号。读取普通记录时刷新活动连接的字节数。`ClearRequestLog(kind)` 仅清空指定分类，保留现有连接。

## 内置分流数据

资源页的在线更新由 `DownloadGeoData` 执行。Android 的 VPN 排除了应用自身，因此普通网络请求无法保证经过 TUN。下载器在运行中的内核里展开 GLOBAL 和嵌套策略组，锁定同一个代理节点供本次两份 DAT、重定向及 SHA-256 文件使用。即使普通分流规则命中 DIRECT，资源也经该节点下载。代理未启动、直连模式、出口为 DIRECT 或 REJECT、节点不可达时均终止在线更新。内置数据库的离线切换独立于该流程。

设置中的资源页可以选择 [MetaCubeX/meta-rules-dat](https://github.com/MetaCubeX/meta-rules-dat) 或 [Loyalsoldier/v2ray-rules-dat](https://github.com/Loyalsoldier/v2ray-rules-dat)，也可以为 GeoIP.dat 和 GeoSite.dat 填写自定义 HTTPS 直链。两套内置资源均可离线切换。本版本两份 GeoIP.dat 的 SHA-256 相同，打包时共用一个副本。Android 资源使用 `.gzip` 扩展名保留压缩内容。

所有配置使用同一套分流数据库。下载新版时，应用先在独立目录校验格式，项目发布文件还要核对上游 SHA-256。配置校验和代理重启成功后再提交资源版本。Mihomo 从当前配置目录读取 DAT 文件，启动时清理旧的分类缓存。更新内置数据时同步核对 `geodata_test.go` 和 Android `ResourceFiles.kt` 中的原始文件 SHA-256、来源和许可说明。

## 验证范围

带 `with_gvisor` 标签的测试使用本地数据报套接字模拟 TUN，校验同一接口的双栈 DNS 收发、AAAA 开关、IPv6 上游、Fake-IP、启停和描述符所有权。独立的本地 HTTP CONNECT 和 UDP 测试检查路由、套接字保护、双向字节计数和请求记录。这些测试无法覆盖 Android 的授权或设备网络环境。

## 构建时的内核适配

Mihomo v1.19.35 解析配置失败时，Go 可能稍后才回收已经创建的代理。回收回调会读取日志级别，此时下一次启动的 `ApplyConfig` 可能正在写入同一字段。应用在初始化时已固定使用 `SILENT`，因此只在级别发生变化时才需要再次写入。

`build-android.sh` 和 `test.sh` 共用 `prepare-overlay.sh`。脚本核对 Mihomo 版本、模块校验和与 `executor.go`、`tunnel.go`、`dns/service.go` 的 SHA-256，通过 Go 的 `-overlay` 为这一次赋值增加判断，并应用 `request.patch` 和 `dns-log.patch`。DNS 补丁读取内核标记的真实响应类型，并为日志提供可取消的查询入口。补丁在 TCP 和 UDP 最终拨号结果及转发结束时通知请求记录模块，避免轮询遗漏短连接。脚本还校验补丁输出。Go 不允许直接覆盖模块缓存中的文件，脚本在独立临时目录内编译，结束后清理副本。升级内核时须重新核对上游代码，校验不符会中止构建。

直接执行 `go test` 会跳过这两项适配。请通过脚本启用配套的 `mihomo_overlay` 标签及竞态检测。

```sh
mise exec -- ./test.sh -count=5 -run 'Test(RejectProfiles|VpnLifecycle)$'
mise exec -- ./test.sh -count=5 -timeout=120s
```
