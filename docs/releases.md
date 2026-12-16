# Lgclash 统一发布

自 v0.1.43 起，[Jsjismsk/Lgclash](https://github.com/Jsjismsk/Lgclash) 在同一个仓库、同一个 `main` 分支管理各平台代码。沿用 Android 的 `vX.Y.Z` 版本序列，每个版本只有一个 Git 标签和一个 GitHub Release。Android ARM64 与 macOS 通用版同时上线，使用各自的签名。iOS 工程同步版本号，真机发布仍需要独立的 Apple 签名和 Network Extension 配置。

## Windows x64

从 v0.1.44 起三端共用根目录版本号。v0.1.44 仅发布 [Windows](../windows/README.md) 预览包，使用 v0.1.44 标签和同名 Release。安装包名为 Lgclash-Windows-x64-v0.1.44.zip，另附 SHA-256 文件。先在草稿中核对标签、提交、字节数和 GitHub 资产摘要，再公开。将 make_latest 设为 false，确保旧版 Android 的 Latest 入口继续指向包含 APK 的版本。Windows 更新器会在列表中匹配相应版本的 x64 ZIP。

以下是 Android 与 macOS 的联合发布流程，适用于两种安装包都已准备好的版本。不要对已有的 Windows 专属标签重复创建 Release。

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

两个平台构建成功后，产物集中到 `artifacts/vX.Y.Z/`。目录包含 APK、DMG、各自的 SHA-256 文件及两份第三方声明。不要提交安装包、签名密钥或构建缓存。

## 发布

确认测试通过，将对应提交推送至 main，并在该提交上创建和推送唯一标签。下列命令使用已经准备好的发布说明文件。

```sh
tag="v$(node -p 'require("./package.json").version')"
git tag -a "$tag" -m "Lgclash $tag · Android & macOS"
git push --atomic origin HEAD:refs/heads/main "refs/tags/$tag"
pnpm release:publish /path/to/release-notes.md
```

发布命令先核对构建提交、远端标签和两个安装包的校验和，上传至同一草稿，核对全部资产的 GitHub 摘要后再发布为 Latest。上传中断时先检查 GitHub 草稿，不要再单独创建平台发布。

[Android 更新器](../src-tauri/gen/android/app/src/main/java/com/liquidglassproxy/client/AndroidUpdates.kt) 从 Latest 选取 `Lgclash-vX.Y.Z-android-arm64-v8a.apk`。[Mac 更新器](../apple/macos/MacUpdates.swift) 从统一标签中选取 `Lgclash-X.Y.Z-macOS-universal.dmg`。请保留文件名格式。macOS v0.9.1 和更早版本只识别旧的 `macos-v` 标签，用户需手动安装一次统一版。历史标签及发布保留。
