# Lgclash for Windows

Windows x64 预览版与 Android 和 macOS 共用版本号 v0.1.44。Windows 的 React 前端、C++20 宿主、TUN 服务和测试分别位于 `windows/web`、`windows/src`、`windows/service` 和 `windows/tests`。Windows 前端沿用 macOS 版的 Liquid Glass、React Bits、Strands 光球和动效，标题使用 SplitText。构建时仍会引用根目录的通用组件、图标、主题资源和分流数据库，无需构建 Apple 客户端。

## 运行

1. 如已运行旧版，请先从托盘退出。将 `Lgclash-Windows-x64-v0.1.44.zip` 完整解压到新目录，以普通用户身份运行 `Lgclash.exe`。程序依赖 [Microsoft Edge WebView2 Evergreen 运行时](https://developer.microsoft.com/microsoft-edge/webview2/)，随包提供 Loader、Qt 运行库、Mihomo 和分流数据库。本预览版没有代码签名。
2. 打开「配置 → 导入配置」，添加可信的 HTTPS 订阅、本地 Clash / Mihomo YAML、JSON，或粘贴节点列表。可以在「代理」离线测速，远程提供者的节点需连接后加载。
3. 在「概览」选择规则、全局或直连模式。首次连接可选仅开放本地端口、Windows 系统代理或 TUN。默认混合端口为 `127.0.0.1:7897`，HTTP 和 SOCKS5 共用。在「设置 → 网络」修改端口。
4. 在「连接」查看路由、流量与连接，必要时关闭连接。「规则」支持查找分流规则。「日志」可以筛选内核消息。进入「设置 → 外观」调整硬件加速，并在「运行环境」查看浏览器上报的图形设备。

| 接管方式 | 行为 |
| --- | --- |
| 仅本地端口 | 需要在使用代理的应用中手动配置地址，系统代理设置保持原样。 |
| 系统代理 | 使用当前用户的 Windows 代理设置。断开时检查设置是否仍由本程序管理，再恢复启动前的值。异常退出后可重新打开程序触发恢复。 |
| TUN | 首次开启时确认安装 TUN 服务并批准 Windows 授权提示。之后从普通窗口直接连接。开启前请检查其他 VPN 或虚拟网卡。 |

默认关闭窗口时退出并停止转发。在「设置 → 窗口」开启最小化到托盘后，可右键托盘图标退出。只允许同一用户运行一个实例。

## 窗口和显卡

在顶部空白区域拖动窗口，双击最大化或还原。普通窗口使用系统圆角，最大化后贴合工作区。WebView2 通过 DirectComposition 显示界面。连续拖动边框时按新尺寸合成上一幅完整画面，暂停或松开时重新计算布局。此时文字和光球可能短暂拉伸。无法创建合成设备时使用普通 WebView2 窗口。

「设置 → 外观」的硬件加速选项控制 WebGL 动效。自动模式在 WebGL 性能受限时回退到静态效果。选择「开启」时仍会按场景与帧间隔调整分辨率。选择「关闭」可使用静态背景。文字、表格和图表保持原分辨率。

在右上角打开「渲染性能」面板。节能、自动、流畅三档的装饰动效上限分别为每秒 15、30、60 帧。滚动、切页和缩放时暂缓背景任务。前台空闲 30 秒后，节能和自动档分别降至每秒 4 帧和 8 帧，移动指针即可恢复，隐藏后暂停绘制。菜单和鼠标交互独立于动效上限。

监视器按秒显示 WebView2 图形进程最忙的 3D 引擎占用，系统未提供计数时显示「—」。界面回调与 P95 帧间隔反映浏览器的动画调度，不等同于显示器的实际呈现帧数。关闭监视器后停止采样。

## 节点、图标和连接

- 概览按实际选中的代理链显示最终节点。规则模式使用 MATCH 或 FINAL 的目标，无兜底规则时采用第一个可见策略组。负载均衡显示策略类型。节点名称只在宽度不足时滚动，点按可进入代理页。
- 代理页可置顶常用策略组，顺序按配置保存在本机。策略组图标使用标准端口的无凭据 HTTPS 图片直链，最大 256 KiB。支持 PNG、JPEG、WebP、GIF 和受限 SVG。缺失或加载失败时显示内置图标。
- 连接表格支持选择显示列、排序、筛选、展开明细和暂停刷新。暂停仅冻结表格，网络继续运行。流量图支持指针悬停与方向键查看近期采样。
- 在代理、连接、规则和日志页按 `Ctrl+F` 可选中搜索框。按 `Esc` 清空搜索，再按一次退出搜索框。

## TUN 服务

- 在「设置 → 网络 → TUN 服务」安装，也可以在第一次开启 TUN 时安装。安装、修复或卸载服务需要管理员授权，日常连接不需要。授权前可取消。请保留同一包内的 `LgclashTunService.exe` 和 `mihomo.exe`。
- 服务名为 `LgclashTun`，安装到 `%ProgramFiles%\Lgclash.Tun`。服务按需启动，通过本机命名管道接受安装时登录用户的请求。它只运行经过哈希校验的内核和固定格式的 TUN 转发配置。订阅、策略和节点凭据由普通权限进程处理。断开后释放虚拟网卡，空闲约 30 秒后服务进程退出。
- 用户内核绑定启用 TUN 前的默认网络接口。切换 Wi-Fi 或有线网络后请重新连接。当前版本未开启严格路由，使用前请按实际需求核对 DNS 路径。删除便携目录前，先断开代理并在设置中卸载不再使用的服务。

## 检查更新

「设置 → 应用更新」从 [GitHub Releases](https://github.com/Jsjismsk/Lgclash/releases) 查找符合 `Lgclash-Windows-x64-v<版本>.zip` 命名的 Windows 包。连接时，检查和下载更新会遵循当前代理的分流设置。未发布 Windows 包时会明确提示。自动检查默认关闭，打开后每 6 小时检查一次。下载需要单独确认，程序会校验发布方提供的 SHA-256 和大小。校验通过后可打开下载目录，退出旧版并解压启动新版。不会自动执行下载内容。

## 数据与限制

- 工作目录位于 `%LOCALAPPDATA%\Lgclash\Windows`。配置、订阅和节点选择使用当前 Windows 用户的 DPAPI 加密保存。校验和启动时会生成临时配置。提供者缓存由 Mihomo 管理，可能含节点信息，请勿直接分享整个目录。
- 混合端口和控制器均绑定本机回环地址。控制器使用随机端口和会话密钥。界面从本地打包资源加载，通过 WebView2 消息调用受限操作。
- 单份配置限制为 4 MiB。下载或校验失败时保留旧配置。支持部分节点分享链接和 Base64 节点列表。暂不支持 AGE、直接导入压缩文件、文件型提供者和 macOS 的手动组自动故障切换。可使用 Mihomo 的 `fallback` 策略组。
- 在 WebGL 2 不可用或性能受限时，自动模式可退回静态效果。硬件加速设置影响背景、光球和玻璃反射，系统合成仍由 WebView2 管理。

## 构建与验证

开发环境使用 Windows x64、PowerShell 7.4 或更新版本、Git、Node.js 24、pnpm 11、CMake 3.24 或更新版本、Ninja、Qt 6.9.3 MinGW 64 位开发包（含 Qt Image Formats、Network、Widgets、Concurrent、Test）和匹配的 MinGW 13.1。让编译器、CMake 和 Ninja 在 PATH 中可用，在仓库根目录运行：

```powershell
./windows/build.ps1 -QtDir C:/Qt/6.9.3/mingw_64
```

脚本会按锁文件安装依赖、构建 Windows 界面、校验内核与 SDK 哈希、编译 Release 版本、运行前端和 C++ 测试并生成 ZIP 和 SHA-256 文件。输出位于 `windows/artifacts`。依赖已就绪时可用 `-SkipInstall`。重新打包时运行 `./windows/package.ps1`，并确保 `windeployqt` 在 PATH 中。应用内嵌同次构建的服务安装程序哈希，请勿混用两个构建的文件。

解压后可在包目录用以下命令进行界面测试。程序使用隔离的数据目录，在当前路径下建立唯一的截图目录，写入各页 PNG 和 `report.jsonl`。第二条命令使用临时 DIRECT 配置和随机本地端口。所有测试均不接管系统流量。

```powershell
Start-Process ./Lgclash.exe -ArgumentList '--ui-smoke' -WindowStyle Hidden -Wait
Start-Process ./Lgclash.exe -ArgumentList '--ui-smoke --local-session' -WindowStyle Hidden -Wait
Start-Process ./Lgclash.exe -ArgumentList '--ui-smoke --resize-test' -WindowStyle Hidden -Wait
Start-Process ./Lgclash.exe -ArgumentList '--ui-smoke --graphics-test --monitor --neon --dark' -WindowStyle Hidden -Wait
```

第三条命令在测试窗口内执行 160 次尺寸变化，检查客户区尺寸、拖动区、圆角支持、最大化、还原及 Unicode 输入。结果保存在 `resize.json`。加上 `--windowed` 可强制测试普通 WebView2 后端。帧率统计基于浏览器动画回调，屏幕实际呈现帧率还受桌面合成器影响。

第四条命令启用硬件动效、霓虹符文和监视器，预热后采集界面回调并切换 12 次菜单。结果写入 `graphics.json`。加 `--idle-test` 可对比空闲一分钟前后的结果，加 `--soak` 可连续运行 60 轮，每轮间隔 60 秒，逐轮追加到 `soak.jsonl`。

`ctest --test-dir windows/build-release --output-on-failure` 运行配置、更新校验、回环转发和 TUN 管道测试。管道测试使用两个普通权限进程。真实系统代理的切换、服务安装、TUN 路由和第三方节点的外网速度需在适当的网络环境中单独验证。
