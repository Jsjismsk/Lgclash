# Liquid Glass Proxy 安卓界面

## System

- 主页、代理、配置、设置共享纯白背景、石墨灰文字和 Liquid Glass UI 控件。页面负责布局和内容，玻璃折射、透镜和操作反馈由组件库绘制。
- 桌面和启动图标使用镂空透明的中继环，通知使用单色轮廓。部分启动器会自动添加底板，设置中提供 1×1「透明中继环」小组件。
- 主页的中继环展示连接状态。外侧 60 个刻度表示秒数。环下方是连接时长，实际操作放在独立文字按钮中。
- 只显示真实状态和流量采样。用户的订阅地址仅在录入时出现在表单中。
- 底部导航用 GlassTabs 展示图标和文字，切换时由组件库移动选中透镜。

## Tokens

以 [src/tokens.css](src/tokens.css) 中的 Tailwind v4 主题为准。界面使用系统中文字体，计时、速度和节点数量使用本地 Chivo Mono。

| 角色 | 变量 | 值 |
| --- | --- | --- |
| 页面底色 | `--color-paper` | `#fff` |
| 主要文字 | `--color-ink` | `#171a20` |
| 说明文字 | `--color-muted` | `#5d6572` |
| 分隔线 | `--color-rule` | `#dce1e9` |
| 选中项目 | `--color-accent` | `#3356ae` |
| 已连接 | `--color-success` | `#037765` |
| 浅色玻璃 | `--color-ice` | `#eef3f9` |
| 分段轨道 | `--color-glacier` | `#e1e9f4` |
| 主要按钮 | `--color-graphite` | `#253447` |

## Controls

- 使用项目中的原版 Liquid Glass UI。通过组件属性和 className 定制内容与配色，保持库文件原样。
- 主要操作用 48px 的 GlassButton，顶栏用 40px 的 GlassButton 和 GlassDialogTrigger。同一行控件保持相同规格。白底上的按钮和信息卡采用 tinted 材质。
- 订阅输入和单列表筛选使用 GlassInput。GlassInputError 与说明文字共享预留空间，错误提示出现时隐藏说明。
- 节点列表每五项共享一组纵向 GlassButtonGroup，保留视口上下的缓冲组。策略组选择使用 GlassDialog 和纵向 GlassTabs。
- 流量开关使用 Switch，刷新频率和代理模式使用 GlassTabs，计时使用 GlassCounter。连接详情、删除确认和策略组选择均使用 GlassDialog。

## Motion

- 保持四页挂载，切页时用 200ms 交叉淡入淡出。失去焦点的页面立即停止接收输入，淡出后移出渲染视口。组件库采用 quick 节奏。
- 中继环在连接状态改变时转动一次。计时和流量更新限于各自的显示区域。
- 遵循系统的减少动态效果偏好。短屏缩小仪表，保留导航，内容区域可独立滚动。

## Exports

[src/base.css](src/base.css) 管理字体和基础交互，[src/index.css](src/index.css) 管理各页布局及响应式规则。
