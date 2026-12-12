# Liquid Glass Proxy 安卓界面

## System

- 主页、代理、配置、设置共享纯白背景、石墨灰文字和 Liquid Glass UI 控件。页面负责布局和内容，玻璃折射、透镜和操作反馈由组件库绘制。
- 桌面和启动图标使用镂空透明的中继环，通知使用单色轮廓。桌面图标的底色由系统启动器决定。
- 主页的中继环展示连接状态。外侧 60 个刻度表示秒数。环下方是连接时长，代理模式在主页切换。启动使用居中的 GlassSlideToConfirm，宽度随屏幕在 248–272px 之间调整，高 96px，滑块直径 88px。断开使用 GlassButton。
- 只显示真实状态和流量采样。用户的订阅地址仅在录入时出现在表单中。
- 底部导航使用 GlassTabs，图标在上、文字在下。没有配置时隐藏代理标签。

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
- 订阅输入使用 GlassInput。GlassInputError 与说明文字共享预留空间，错误提示出现时隐藏说明。
- 代理页用 GlassAccordion 的 tiles 样式按配置顺序展示策略组，支持同时展开多个组。节点与策略组共用一层玻璃，行间以细线分隔。每组列表独立滚动，只渲染视口内和附近的节点。行内两个 GlassButtonGroupItem 分别用于选择和测试延迟。
- 流量开关使用 Switch，刷新频率和代理模式使用 GlassTabs，计时使用 GlassCounter。连接详情和删除确认采用 GlassDialog。
- 配置页顶部的 GlassButtonGroup 收纳更新全部和添加菜单。每份配置的名称、同步按钮和更多按钮共用一个横向 GlassButtonGroup。行尾的 GlassMenu 提供查看原文和删除操作。
- 设置页分为工具、偏好设置和其他，采用带图标的纵向按钮组，二级页面支持左上角和系统返回。

## Motion

- 切页时先用 85ms 淡出旧页并卸载，再用 115ms 淡入目标页。切换过程中只挂载一页，导航保持响应。组件库采用 quick 节奏。
- 四个主页面的标题使用 React Bits SplitText。中文按字、英文按词依次淡入并上移 5px，每段持续 220ms，间隔 32ms。节点滚动和测速更新时保持标题静止。
- 中继环在连接状态改变时转动一次。计时和流量更新限于各自的显示区域。
- 遵循系统的减少动态效果偏好。短屏缩小仪表，保留导航，内容区域可独立滚动。

## Exports

[src/base.css](src/base.css) 管理字体和基础交互，[src/index.css](src/index.css) 管理各页布局及响应式规则。
