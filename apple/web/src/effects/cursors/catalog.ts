export const cursorOptions = [
  { value: "system", name: "系统光标", label: "默认指针" },
  { value: "glow", name: "Glow Cursor", label: "流光" },
  { value: "swarm", name: "Swarm Cursor", label: "流动粒子" },
  { value: "ghost", name: "Ghost Cursor", label: "烟雾" },
  { value: "blob", name: "Blob Cursor", label: "液态金属" },
  { value: "splash", name: "Splash Cursor", label: "水墨飞溅" },
  { value: "ribbons", name: "Ribbons", label: "光带" },
  { value: "pixel", name: "Pixel Trail", label: "像素拖尾" },
  { value: "grid", name: "Cursor Grid", label: "感应网格" },
  { value: "target", name: "Target Cursor", label: "目标锁定" },
  { value: "crosshair", name: "Crosshair", label: "十字坐标" },
  { value: "spark", name: "Click Spark", label: "点击火花" },
  { value: "text", name: "Text Cursor", label: "文字拖尾" },
  { value: "image", name: "Image Trail", label: "图片拖尾" },
  { value: "meta", name: "Meta Balls", label: "液滴融合" },
] as const

export type CursorEffect = (typeof cursorOptions)[number]["value"]
