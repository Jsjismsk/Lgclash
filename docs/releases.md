# Android 和 macOS 的发布管理

建议继续使用 [Jsjismsk/Lgclash](https://github.com/Jsjismsk/Lgclash) 的一个仓库和一个 `main`。Android 与 macOS 各自升级版本、构建、签名和发布。双方继续共用 Mihomo 模块版本、配置处理代码、地理数据、图标和主题素材。

| 平台 | 代码与构建入口 | Git 标签 | GitHub Release 产物 |
| --- | --- | --- | --- |
| Android | 根目录的 `src/`、`src-tauri/`，执行 `pnpm android:release` | 沿用 `v0.1.x` | `Lgclash-v0.1.x-android-arm64-v8a.apk`、SHA-256 和声明文件 |
| macOS | `apple/web/`、`apple/macos/`，执行 `./apple/scripts/build-mac.sh` | `macos-vX.Y.Z`，例如 `macos-v0.8.0` | `Lgclash-0.8.0-macOS-universal.dmg`、SHA-256 |

Android 版本号在根目录的 `package.json` 和相应的 Tauri 配置中维护。macOS 包版本取自 `apple/web/package.json`。两端可使用短期任务分支，通过 PR 合入同一条 `main`。平台标签打在实际构建安装包的提交上。发布页标题带上平台名，README 可为 Android 和 macOS 各放一个下载入口。

## 保护 Android 自动更新

现有 Android 客户端读取 [GitHub 的 Latest Release API](https://docs.github.com/en/rest/releases/releases#get-the-latest-release)。客户端按 `v<版本>` 解析标签，并寻找固定命名的 APK。让只带 DMG 的发布成为 Latest 会中断这些客户端的自动更新。 [Android 更新器](../src-tauri/gen/android/app/src/main/java/com/liquidglassproxy/client/AndroidUpdates.kt)

从 macOS v0.8.0 起，[Mac 更新器](../apple/macos/MacUpdates.swift) 分页读取 GitHub Releases，按主、次、补丁版本号选择最高的 `macos-vX.Y.Z` 正式版。安装包必须使用表中的通用版命名，且 GitHub 资产需要提供文件大小与 `sha256:` 摘要。草稿和预发布版本不会触发自动下载。

发布 macOS 正式版时显式使用 `gh release create --latest=false`。发布后检查 `/releases/latest` 仍返回带 APK 的 Android 版本，再核对 macOS 资产的 SHA-256 与本地 DMG 一致。 [GitHub CLI release create](https://cli.github.com/manual/gh_release_create)

## 自动化与签名

需要自动化时，可拆成 Android 和 macOS 两套工作流。PR 检查按平台目录及各自使用的共享目录触发。正式构建按标签 `v*` 和 `macos-v*` 分别触发。GitHub Actions 对标签推送不评估路径过滤。每条工作流使用各平台的构建工具、签名凭据和发布产物。 [GitHub Actions 触发规则](https://docs.github.com/en/actions/writing-workflows/workflow-syntax-for-github-actions#onpushpull_requestpull_request_targetpathspaths-ignore)

测试版使用本地临时签名时，在发布说明中明确标注未经 Apple 公证。使用 Developer ID 分发时，设置 `APPLE_SIGN_IDENTITY` 和 `APPLE_NOTARY_PROFILE` 后运行 `./apple/scripts/build-mac.sh --distribution`。只有签名、公证、装订和 Gatekeeper 评估全部通过后才导出新 DMG。请核对本次构建的版本和 SHA-256，再上传对应产物。[Apple 的 macOS 分发说明](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)
