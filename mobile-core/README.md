# Android 与 macOS 的 Mihomo 内核

两端使用 [MetaCubeX/mihomo v1.19.35](https://github.com/MetaCubeX/mihomo/releases/tag/v1.19.35)，依赖版本和校验和见 [go.mod](go.mod) 与 [go.sum](go.sum)。Android 的 [构建脚本](build-android.sh) 使用 gomobile 导出整套运行时。macOS 的 [构建脚本](../apple/scripts/build-mac.sh) 从同一模块直接链接内核。

## 订阅

- 订阅下载只使用 `mihomo/1.19.35`，HTTPS 跳转和正文读取共用 20 秒预算。Android 未连接时直连，运行时通过 Mihomo 的内部 TCP 入口执行分流。macOS 使用 URLSession，运行时指向当前 mixed 端口。两端都不会为了更新订阅修改系统代理。
- 平台层处理响应编码和未标记的 gzip、zlib。[NormalizeProfile](subscription.go) 处理 YAML、JSON、数组、分享链接及 Base64。链接转换调用 Mihomo 的 `common/convert.ConvertsV2Ray`。完整配置保留规则和组引用，只在无显式引用的纯节点列表中过滤无效节点。下载的订阅需要节点或提供器。
- 原始配置和覆写后的有效配置都要通过校验。Android 正在运行时使用私有进程校验，避免更换当前内核的全局目录。macOS 在独立进程内加载内置地理数据库、执行实际解析。校验失败时保留已有订阅。
- 实现参考 FlClash v0.9.5 的 [下载](https://github.com/concord-net/FlClash/blob/v0.9.5/lib/common/request.dart)、[路由](https://github.com/concord-net/FlClash/blob/v0.9.5/lib/common/http.dart) 和 [校验与转换](https://github.com/concord-net/FlClash/blob/v0.9.5/lib/core/controller.dart)。此版本的 FlClash 可使用用户自定义 UA，内核来自其 [Clash.Meta 子模块](https://github.com/chen08209/Clash.Meta/tree/fea29264f541cba170bb8b7dda84697aa1dbcc3b)。本项目固定使用官方 Mihomo 版本和上述 UA。

仅包含远程提供器的订阅有时会用唯一的 `MATCH` 规则把下载请求分回同一个空组。两端使用相同的引导规则，在没有本地节点、没有额外分流规则、提供器未指定下载代理且兜底组直接依赖该提供器时，给提供器指定 `DIRECT`。这项调整只作用于提供器自身的请求，保留显式路由。

## 构建和验证

Android 的 `VpnService` 创建虚拟网卡，负责路由、应用分流和外连 socket 保护。Mihomo 在流量进入前恢复手选策略。Android 的编译覆盖层只用于请求、DNS 日志和日志级别同步，构建和竞态测试都校验覆盖层的输入与输出。macOS 的 TUN 服务只创建和配置网卡，Mihomo 以普通用户权限处理订阅与转发。

在仓库根目录执行以下命令。Android 环境和签名说明见 [开发文档](../docs/development.md)，macOS 依赖及升级步骤见 [Apple 版说明](../apple/README.md)。

```sh
mise exec -- pnpm test:core
mise exec -- pnpm android:core
./apple/scripts/test-mac.sh
```

回归测试使用本地模拟出口，检查订阅下载和解析、节点选择、HTTP 与 SOCKS 流量、离线测速、DNS 和错误回滚。真机 TUN、系统权限与特定服务商的线路可用性需单独验证。
