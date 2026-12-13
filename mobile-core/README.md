# Android 配置兼容与 Concord 内核

Android 的实际连接、DNS 解析和路由由 Rust Concord 内核运行。此目录包含 Lgclash 的 Go 配置辅助代码，以及用来检查订阅兼容性的 Mihomo 回归测试。

## 构建

在项目根目录安装 mise 声明的工具、CMake、Android SDK 和 NDK r29，并安装 Rust 的 `aarch64-linux-android` 标准库。默认 SDK 路径为 `$HOME/Library/Android/sdk`。也可设置 `ANDROID_HOME` 和 `NDK_HOME`。

```sh
mise exec -- pnpm android:core
```

- [Concord 构建脚本](../scripts/build-concord-android.sh) 从固定提交 `b7828ab388e230a3cb85219d937a35a52be93cb7` 构建 `libconcord.so`，再编译 JNI 桥 `liblgclash_concord_jni.so`。两者在 `src-tauri/gen/android/app/src/main/jniLibs/arm64-v8a/` 中由 Gradle 打包，ELF LOAD 段采用 16 KiB 对齐。[Concord 源码](https://github.com/concord-net/concord/tree/b7828ab388e230a3cb85219d937a35a52be93cb7)
- [Go 构建脚本](build-android.sh) 生成 `src-tauri/gen/android/app/libs/mobilecore.aar`。Java 接口只包含订阅规范化、网络选项、配置覆写与资源下载。Mihomo 依赖继续提供旧版文件解析、节点链接转换和兼容性测试。
- Android 包未包含 Concord 的可选 Tailscale 动态库。

## Android 接入

[ConcordHost](../src-tauri/gen/android/app/src/main/java/com/liquidglassproxy/client/ConcordHost.kt) 通过 C ABI 开启 JSON-RPC 会话。常规请求串行发送。连接、流量和 DNS 事件使用独立会话，消费一批后向内核追加一份事件发送额度。Kotlin 以原有格式向前端提供策略组、日志与流量数据。

`VpnService` 按网络计划创建 Android VPN，管理应用分流、路由和本机代理。启用 TUN 时，向 Rust 传入 VPN 文件描述符的副本，服务持有原描述符。启动失败后通过 `tun.stop` 释放已交给内核但未启用的描述符。JNI 调用 `VpnService.protect` 保护外连套接字，Android 10 起可按连接信息查询 UID。

仅开启系统代理时，Android 不添加默认路由，由 Concord 托管回环 HTTP 代理。选择代理策略组、节点、启动模式和端口等原有设置仍由应用保存。候选配置交给 Concord 的 `config.validate` 和 `profile.inspect` 检查，随后才替换保存或重新启动连接。

## 内置分流数据

设置中的资源页可以选择内置的 MetaCubeX 或 Loyalsoldier 数据库，也可以使用自定义 HTTPS 直链。更新过程保留现有长度、格式和校验和限制。Concord 的数据库从应用私有目录读取。[MetaCubeX/meta-rules-dat](https://github.com/MetaCubeX/meta-rules-dat) · [Loyalsoldier/v2ray-rules-dat](https://github.com/Loyalsoldier/v2ray-rules-dat)

资源页在线更新使用受密码保护的 Concord 回环出口。下载适配器校验重定向并限制响应大小，资源校验和连接重建成功后提交版本。代理未启动或远程出口不可用时更新会失败，本地数据库仍可离线切换。

## 验证

```sh
mise exec -- pnpm test:core
```

Go 测试覆盖订阅解码、配置转换、Android 网络计划和资源下载，还保留旧内核的 TUN、DNS、TCP 与 UDP 回归用例。`test.sh` 和 `build-android.sh` 共用 `prepare-overlay.sh`。脚本核对 Mihomo v1.19.35 和补丁目标文件的校验和，再在临时工作区应用编译覆盖层。`go test` 直接运行时不会使用这些覆盖层。Go 测试结果不能替代 Android 上实际 Concord 隧道、系统代理和数据转发的验证。
