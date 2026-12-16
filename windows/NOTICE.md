# Lgclash for Windows

The Windows client reuses the React interface and bundled artwork from [Lgclash](https://github.com/Jsjismsk/Lgclash). See the included notices and individual font licenses. The title on Windows uses [React Bits SplitText](https://reactbits.dev/text-animations/split-text), installed from the React Bits registry, and [GSAP React](https://github.com/greensock/react).

The application includes the original [Liquid Glass UI](https://github.com/bilalgursen/liquid-glass) components. Its Sweep effect includes Distortion Waves from [Jakub Antalik](https://github.com/Jakubantalik/Libraries.dev), MIT License, Copyright (c) 2026 Jakub Antalik. See the full MIT license in THIRD_PARTY_NOTICES.txt. React Bits components, including the Strands orb, animated backgrounds, cursors, Reflective Card, Metallic Paint, counters and text effects, are included under the React Bits terms in the same file.

- [Qt 6.9.3](https://download.qt.io/archive/qt/6.9/6.9.3/single/) is dynamically linked. Its libraries and plugins are replaceable. See qt-lgpl.txt and the GNU GPL v3 text in mihomo.txt.
- [Mihomo v1.19.35](https://github.com/MetaCubeX/mihomo/tree/v1.19.35) runs as a separate, unmodified executable. Its license is in mihomo.txt.
- [yaml-cpp 0.8.0](https://github.com/jbeder/yaml-cpp/tree/0.8.0) is included under the MIT license in yaml-cpp.txt.
- The [Microsoft WebView2 SDK](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4402.50) supplies WebView2Loader.dll. See webview2.txt. The browser runtime is provided by Windows or installed separately.
- The MinGW-w64 build uses GCC 13.1 runtime libraries under the [GCC Runtime Library Exception](https://www.gnu.org/licenses/gcc-exception-3.1.html).
