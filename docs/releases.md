# Android 和 macOS 的发布管理

建议继续使用 [Jsjismsk/Lgclash](https://github.com/Jsjismsk/Lgclash) 的一个仓库和一个 `main`。Android 与 macOS 各自升级版本、构建、签名和发布。双方继续共用 Concord 修订、配置处理代码、地理数据、图标和主题素材。

| 平台 | 代码与构建入口 | Git 标签 | GitHub Release 产物 |
| --- | --- | --- | --- |
| Android | 根目录的 `src/`、`src-tauri/`，执行 `pnpm android:release` | 沿用 `v0.1.x` | `Lgclash-v0.1.x-android-arm64-v8a.apk`、SHA-256 和声明文件 |
| macOS | `apple/web/`、`apple/macos/`，执行 `./apple/scripts/build-mac.sh` | `macos-v0.2.x`，例如 `macos-v0.2.1` | `Lgclash-0.2.1-macOS-universal.dmg`、SHA-256 |

Android 版本号在根目录的 `package.json` 和相应的 Tauri 配置中维护。macOS 包版本取自 `apple/web/package.json`。两端可使用短期任务分支，通过 PR 合入同一条 `main`。平台标签打在实际构建安装包的提交上。发布页标题带上平台名，README 可为 Android 和 macOS 各放一个下载入口。

## 保护 Android 自动更新

现有 Android 客户端读取 [GitHub 的 Latest Release API](https://docs.github.com/en/rest/releases/releases#get-the-latest-release)。客户端按 `v<版本>` 解析标签，并寻找固定命名的 APK。让只带 DMG 的发布成为 Latest 会中断这些客户端的自动更新。 [Android 更新器](../src-tauri/gen/android/app/src/main/java/com/liquidglassproxy/client/AndroidUpdates.kt)

macOS 首发可设为预发布。若需要直接发布为稳定版，创建 Release 时显式取消「设为最新发布」，CLI 对应 `gh release create --latest=false`。发布后查一次 `/releases/latest`，确认它仍返回带对应 APK 的 Android 版本。后续可让两端的更新器各按平台标签和安装包名称筛选，再独立判断本平台的最新稳定版。 [GitHub CLI release create](https://cli.github.com/manual/gh_release_create)

## 自动化与签名

需要自动化时，可拆成 Android 和 macOS 两套工作流。PR 检查按平台目录及各自使用的共享目录触发。正式构建按标签 `v*` 和 `macos-v*` 分别触发。GitHub Actions 对标签推送不评估路径过滤。每条工作流使用各平台的构建工具、签名凭据和发布产物。 [GitHub Actions 触发规则](https://docs.github.com/en/actions/writing-workflows/workflow-syntax-for-github-actions#onpushpull_requestpull_request_targetpathspaths-ignore)

本机 DMG 的临时签名用于本地验证。准备对外分发时，通过 Apple Developer ID Application 签名和公证，再把对应产物上传到 macOS 的 Release。 [Apple 的 macOS 分发说明](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)
