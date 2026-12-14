export const cursorOptions = [
  { value: "glass", name: "玻璃指针", label: "半透明箭头" },
  { value: "glow", name: "Glow Cursor", label: "微光拖尾" },
  { value: "ribbons", name: "Ribbons", label: "细光带" },
  { value: "target", name: "Target Cursor", label: "贴合控件边缘" },
  { value: "crosshair", name: "Crosshair", label: "细线准星" },
] as const

export type CursorEffect = (typeof cursorOptions)[number]["value"]

export const defaultCursorEffect: CursorEffect = "glass"

export function normalizeCursorEffect(value: unknown): CursorEffect {
  return cursorOptions.find((option) => option.value === value)?.value ?? defaultCursorEffect
}
