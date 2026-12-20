# 双端动效

全屏场景的渲染和主题色由 Android 与 Mac 共用。已有 React Bits 背景保留各自的注册表组件。Lgclash 自制场景直接由画布绘制，不依赖远程素材。星点位置来自固定种子，同一主题的缩略图、静止帧和动画共有相同构图。

## 主要项目

引入动效库前核对 GitHub 仓库、文档和许可。本轮选用的四个项目在核对时均超过 10,000 颗星。具体许可随安装包分发。

| 项目 | 官方文档 | 用途 |
|---|---|---|
| [Motion](https://github.com/motiondivision/motion) | [JavaScript 动画](https://motion.dev/docs/animate) | 设置面板入场，使用轻量入口 |
| [Three.js](https://github.com/mrdoob/three.js) | [使用手册](https://threejs.org/manual/) | 三维场景与原有 WebGL 渲染 |
| [React Bits](https://github.com/DavidHDev/react-bits) | [组件指南](https://reactbits.dev/get-started/introduction) | 光球、背景、标题和页面过渡 |
| [Lucide](https://github.com/lucide-icons/lucide) | [React 图标](https://lucide.dev/guide/packages/lucide-react) | 导航与工具图标 |

## 交互与检测

- 12 款原创场景共用同一套调色和手势逻辑。只选择一种颜色时，向明暗两端生成同色系色阶。指针事件只记录归一化坐标，绘制在下一帧执行。缩略图不接收全局指针事件。
- 系统减少动态效果和静态模式保留构图。自动模式持续收到慢帧时先降低负载，再暂停高开销绘制。手动重新检测可重新评估当前负载。
- 「流畅度检测」采样前台 WebView 的 requestAnimationFrame 间隔，使用采样数除以累计时间估算回调帧率，长间隔保留在分布内。P95 使用升序第 ⌈0.95 × 样本数⌉ 个间隔。60、90、120 Hz 采用各自的时间预算，允许 0.35 ms 时间戳舍入偏差。
- 本机记录仅含最近三次测量的时间间隔和渲染档位。页面跳转不会中断测量。退出前台、取消或无法持续收到帧回调时放弃本次结果。不能以此推断屏幕刷新率或 GPU 实际呈现帧数。

## 渲染约束

- 光球外环只旋转与光球等大的 HTML 图层，SVG 使用正坐标。验收时将旋转周期分为 32 段，比较主页与预览中心偏差及半径。
- 全屏动态背景由浏览器垂直同步驱动。离屏、进入后台和系统开启减少动态效果时不继续提交动画帧。小图只需低频预览。
- 新增一款背景时检查横竖屏、明暗配色、单色与七色、热切换、长列表和后台恢复。测试刷新率需要真机。模拟器、离屏测试窗口与实际屏幕刷新率不能直接等同。
