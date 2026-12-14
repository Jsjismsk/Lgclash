export const cursorOptions = [
  { value: "glass", name: "玻璃指针", englishName: "Glass pointer", label: "半透明箭头", englishLabel: "Translucent arrow" },
  { value: "glow", name: "Glow Cursor", englishName: "Glow Cursor", label: "微光拖尾", englishLabel: "Soft glowing trail" },
  { value: "ribbons", name: "Ribbons", englishName: "Ribbons", label: "仅显示光带拖尾", englishLabel: "Ribbon trails only" },
  { value: "target", name: "Target Cursor", englishName: "Target Cursor", label: "悬停时四角贴合目标", englishLabel: "Frame controls, icons and headings" },
  { value: "crosshair", name: "Crosshair", englishName: "Crosshair", label: "细线准星与四角选框", englishLabel: "Crosshair with corner brackets" },
] as const

export type CursorEffect = (typeof cursorOptions)[number]["value"]

export const defaultCursorEffect: CursorEffect = "glass"

export function normalizeCursorEffect(value: unknown): CursorEffect {
  return cursorOptions.find((option) => option.value === value)?.value ?? defaultCursorEffect
}
