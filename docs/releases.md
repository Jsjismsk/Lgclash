# Lgclash 统一发布

自 v0.1.43 起，[Jsjismsk/Lgclash](https://github.com/Jsjismsk/Lgclash) 在同一个仓库管理各平台代码。沿用 Android 的 `vX.Y.Z` 版本序列，每个版本只有一个 Git 标签和一个 GitHub Release。完整发布包含 Windows x64、Android ARM64 与 macOS 通用版。Android 与 macOS 使用各自的签名。iOS 工程同步版本号，真机发布仍需要独立的 Apple 签名和 Network Extension 配置。

## Windows x64

从 v0.1.44 起三端共用根目录版本号。v0.1.44 仅发布 [Windows](../windows/README.md) 预览包，使用 v0.1.44 标签和同名 Release。安装包名为 Lgclash-Windows-x64-v0.1.44.zip，另附 SHA-256 文件。先在草稿中核对标签、提交、字节数和 GitHub 资产摘要，再公开。将 make_latest 设为 false，确保旧版 Android 的 Latest 入口继续指向包含 APK 的版本。Windows 更新器会在列表中匹配相应版本的 x64 ZIP。

Windows 客户端先行发布与三端同时发布共用下方流程。Windows 先行发布后，等签名就绪可以在同一 Release 补上另外两端。

## 版本与构建

在仓库根目录执行。版本以根目录 `package.json` 为准。以下以已经发布的版本为例，下一次请使用新的版本号。

```sh
pnpm version:sync 0.1.43
pnpm version:check
```

同步脚本同时更新 Tauri、Cargo、Apple Web、iOS 工程和 Windows 的前端、CMake、文件版本。Apple 的构建号沿用 Android 的整数版本码，计算规则是主版本号乘 1000000 加次版本号乘 1000 再加补丁号。v0.1.43 对应 1043。macOS 的显示版本和更新比较使用三段版本号。

按 [Android 构建说明](development.md) 和 [Apple 构建说明](../apple/README.md) 准备工具、依赖和签名。在完成测试并提交源码后，从干净的工作目录构建。

```sh
pnpm test:core
./apple/scripts/test-mac.sh
pnpm release:build
```

默认 macOS 包使用本地签名，发布说明需标明未公证。配置好 `APPLE_SIGN_IDENTITY` 与 `APPLE_NOTARY_PROFILE` 后可用 `pnpm release:build --distribution` 验证 Developer ID 签名和 Apple 公证。Android 沿用原发布密钥。

Android 和 macOS 构建成功后，`artifacts/vX.Y.Z/` 中包含 APK、DMG、各自的 SHA-256 文件、两份第三方声明与本地构建记录 `.commit`。

在 Windows x64 上从同一提交的干净检出目录运行 [Windows 构建脚本](../windows/README.md#构建与验证)。将 `windows/artifacts/` 同版本的 `.zip`、`.zip.sha256` 和 `.zip.build.json` 复制到签名主机的 `artifacts/vX.Y.Z/`。构建记录用于核对来源，不作为附件上传。不要提交安装包、签名密钥或构建缓存。

## 发布

确认测试通过，将对应提交推送至远端。首次发布该版本时，在该提交上创建并推送唯一标签。需要先登录 GitHub CLI，准备好发布说明。

```sh
tag="v$(node -p 'require("./package.json").version')"
git tag -a "$tag" -m "Lgclash $tag · Windows, Android & macOS"
git push origin "refs/tags/$tag"
pnpm release:publish /path/to/release-notes.md
```

默认模式会核对三端的构建提交、远端标签和安装包校验和。八个附件都上传到同一草稿并通过 GitHub 摘要和大小检查后，脚本再公开发布并设为 Latest。上传中断后可以用相同命令继续，遇到未知附件或不一致的摘要会停止。

### Windows 先行发布

如需先发 Windows，在 Windows 构建主机上使用已有标签和 `windows/artifacts/` 中的三个文件。下面的命令只公开 ZIP 与校验文件，保留现有 Latest。

```sh
pnpm release:publish /path/to/windows-notes.md --windows-only
```

待两端签名就绪，检出同一标签的提交并执行 `pnpm release:build`。在签名主机使用包含三端说明的发布文案，执行下方命令。脚本先核对已有 ZIP 和校验文件的摘要，在原发布页追加两端产物，不覆盖 Windows 包。由于发布页已公开，附件会在上传成功时逐个可见，全部通过验证后才会更新说明并设为 Latest。若代码已变更，请用新版本号走完整发布流程。

```sh
pnpm release:publish /path/to/all-clients.md --complete
```

[Android 更新器](../src-tauri/gen/android/app/src/main/java/com/liquidglassproxy/client/AndroidUpdates.kt) 从 Latest 选取 `Lgclash-vX.Y.Z-android-arm64-v8a.apk`。[Mac 更新器](../apple/macos/MacUpdates.swift) 从统一标签中选取 `Lgclash-X.Y.Z-macOS-universal.dmg`。请保留文件名格式。macOS v0.9.1 和更早版本只识别旧的 `macos-v` 标签，用户需手动安装一次统一版。历史标签及发布保留。
