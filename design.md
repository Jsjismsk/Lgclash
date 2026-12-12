# Liquid Glass Proxy 安卓界面

## System

- 全应用共享固定的白底浅灰蓝点阵和石墨灰文字。设置菜单用平面列表，导航和主要操作使用 Liquid Glass UI。
- 桌面和启动图标使用镂空透明的中继环，通知使用单色轮廓。桌面图标的底色由系统启动器决定。
- 主页的中继环展示连接状态，外侧 60 个刻度表示秒数。环下方依次展示连接时长、下载和上传统计、连接操作。代理模式切换位于连接操作与底部导航之间，隐藏流量统计时仍保持在底部。
- 启动使用居中的 GlassSlideToConfirm，宽度随屏幕在 216–240px 之间调整，高 56px，手柄直径 48px。断开使用等宽的 GlassButton，切换状态时保持计时器位置稳定。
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
| 设置分组底色 | `--color-list` | `#f5f6f8` |
| 设置项图标 | `--color-list-icon` | `#424956` |
| 行尾箭头 | `--color-chevron` | `#858d9b` |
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
- 配置页顶部的 GlassButtonGroup 收纳更新全部和添加菜单。每份配置的名称、同步按钮和更多按钮共用一个横向 GlassButtonGroup。使用 GlassDropdownMenu 展开操作，保留触发按钮和文件名。
- 设置页分为工具、偏好设置和其他。每组在纯色浅灰底上展示图标、名称和行尾箭头，细分隔线与名称对齐。行高 48–56px，仅按下的行高亮。二级页面支持左上角和系统返回。

## Motion

- React Bits DotGrid 在页面切换时保持挂载。点按控件或空白处时，蓝色波纹从落点扩散。滚动和拖动滑块不触发点击波纹。背景在静止或应用进入后台时停止绘制，开启减少动态效果后仅显示静态点阵。
- 底栏切页时旧页在 60ms 内降到 88% 不透明度，卸载后新页用 115ms 恢复至不透明。切换过程中只挂载一页。打开同一栏目的详情和返回列表时直接切换，保持内容区亮度。组件库采用 quick 节奏。
- 原生请求期间阻止重复操作。切换模式、选择节点或同步配置时保持无关控件的亮度和位置，只有正在同步的按钮显示旋转反馈。
- 四个主页面的标题使用 React Bits SplitText。中文按字、英文按词依次淡入并上移 5px，每段持续 220ms，间隔 32ms。节点滚动和测速更新时保持标题静止。
- 中继环在连接状态改变时转动一次。计时和流量更新限于各自的显示区域。
- 遵循系统的减少动态效果偏好。短屏缩小仪表，保留导航，内容区域可独立滚动。

## Exports

[src/base.css](src/base.css) 管理字体和基础交互，[src/index.css](src/index.css) 管理各页布局及响应式规则。
