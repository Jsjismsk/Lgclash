# Liquid Glass Proxy

Android 和 Windows 共用 `src/` 下的 React 界面。`src-tauri/` 存放应用配置和 Rust 入口。`@/` 指向 `src/`，Tailwind CSS v4 从 `src/index.css` 加载。

Liquid Glass UI 组件位于 `src/components/liquid-glass/`。首页使用其中的 `GlassCard`。

## 安装和预览

```sh
mise install
mise exec -- pnpm install --frozen-lockfile
mise exec -- pnpm dev
```

在浏览器打开 <http://localhost:1420>。按 `Ctrl+C` 停止预览后，用 `mise exec -- pnpm tauri dev` 启动本机窗口。

## Android

完成 [Android SDK 和 NDK 配置](https://v2.tauri.app/start/prerequisites/#android)后，在项目根目录运行以下命令。`init` 每个项目执行一次。启动模拟器或连接开启了 USB 调试的手机后运行 `dev`。

```sh
mise exec -- pnpm tauri android init
mise exec -- pnpm tauri android dev
```

## Windows

在 Windows 上安装 [C++ Build Tools 和 WebView2](https://v2.tauri.app/start/prerequisites/#windows)，再用 mise 安装项目工具。运行 `mise exec -- pnpm tauri dev` 调试，运行 `mise exec -- pnpm tauri build` 生成安装包。
