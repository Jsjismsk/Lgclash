export const cursorOptions = [
  { value: "glass", name: "玻璃指针", englishName: "Glass pointer", label: "半透明箭头", englishLabel: "Translucent arrow" },
  { value: "glow", name: "Glow Cursor", englishName: "Glow Cursor", label: "微光拖尾", englishLabel: "Soft glowing trail" },
  { value: "ribbons", name: "Ribbons", englishName: "Ribbons", label: "细光带", englishLabel: "Delicate ribbons" },
  { value: "target", name: "Target Cursor", englishName: "Target Cursor", label: "贴合控件边缘", englishLabel: "Follows control outlines" },
  { value: "crosshair", name: "Crosshair", englishName: "Crosshair", label: "细线准星", englishLabel: "Fine crosshair" },
] as const

export type CursorEffect = (typeof cursorOptions)[number]["value"]

export const defaultCursorEffect: CursorEffect = "glass"

export function normalizeCursorEffect(value: unknown): CursorEffect {
  return cursorOptions.find((option) => option.value === value)?.value ?? defaultCursorEffect
}
