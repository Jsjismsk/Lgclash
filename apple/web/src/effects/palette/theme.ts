import { useLayoutEffect } from "react"
import { isHex, paletteRoles, readableColor, type RoleColors } from "../../../../../src/theme/palette"

export { isHex, paletteRoles, readableColor }

export const defaultColors = ["#8056c5", "#ad70c7", "#ca718f", "#f8d6e6", "#acdfe8", "#6377d7", "#48326f"]
export const maxColors = defaultColors.length

export function normalizeColors(value: unknown): string[] {
  const colors = Array.isArray(value) ? value.filter(isHex).slice(0, maxColors).map((color) => color.toLowerCase()) : []
  return colors.length ? colors : defaultColors
}

export function blendColor(from: string, to: string, strength: number): string {
  return "#" + [1, 3, 5].map((index) => {
    const start = Number.parseInt(from.slice(index, index + 2), 16)
    const end = Number.parseInt(to.slice(index, index + 2), 16)
    return Math.round(start + (end - start) * strength).toString(16).padStart(2, "0")
  }).join("")
}

function hue(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16))
  const max = Math.max(r, g, b)
  const range = max - Math.min(r, g, b)
  if (!range) return 0
  const sector = max === r ? (g - b) / range : max === g ? 2 + (b - r) / range : 4 + (r - g) / range
  return (sector * 60 + 360) % 360
}

export function usePaletteStyles(colors: string[], roles:RoleColors, dark: boolean) {
  useLayoutEffect(() => {
    const [primary, secondary, warm, light, cool, blue, deep] = paletteRoles(colors,roles)
    const foreground = dark ? "#faf6ff" : "#140e20"
    const paper = dark ? "#15121b" : "#fbf9fd"
    const pigment = dark ? blendColor(secondary, "#19141f", 0.78) : blendColor(light, "#ffffff", 0.76)
    const success = readableColor("#279a73", dark)
    const warning = readableColor("#e39225", dark)
    const error = readableColor("#e34359", dark)
    const info = readableColor(blendColor(primary, blue, 0.44), dark)
    const ink = readableColor(primary, dark)
    const palePrimary = blendColor(primary, dark ? "#f1e8ff" : "#ffffff", 0.63)
    const variables: Record<string, string> = {
      "--background": blendColor(deep, paper, dark ? 0.92 : 0.96),
      "--foreground": blendColor(deep, foreground, 0.91),
      "--muted-foreground": readableColor(blendColor(secondary, dark ? "#c8bfd3" : "#5c5366", 0.68), dark),
      "--quiet": readableColor(blendColor(deep, dark ? "#bdb0cd" : "#71647e", 0.72), dark),
      "--primary": ink,
      "--primary-foreground": dark ? "#16111e" : "#ffffff",
      "--ring": ink,
      "--glass-pigment": pigment,
      "--glass-shade": dark ? blendColor(light, "#dfd4ed", 0.55) : blendColor(deep, "#736481", 0.55),
      "--glass-bright": blendColor(light, "#ffffff", 0.72),
      "--glass-primary-pigment": palePrimary,
      "--glass-primary-foreground": blendColor(deep, "#160e20", 0.78),
      "--glass-aura": blendColor(cool, deep, dark ? 0.75 : 0.35),
      "--glass-tint": blendColor(pigment, cool, .12),
      "--glass-cool": cool,
      "--glass-light": light,
      "--app-secondary": readableColor(secondary,dark),
      "--color-deep":readableColor(deep,dark),
      "--download": readableColor(blue, dark),
      "--upload": readableColor(warm, dark),
      "--success": success,
      "--warning": warning,
      "--destructive": error,
      "--toast-success": success,
      "--toast-warning": warning,
      "--toast-error": error,
      "--toast-info": info,
      "--wallpaper-hue": `${Math.round(hue(primary) - hue(defaultColors[0]))}deg`,
    }
    const root = document.documentElement
    for (const [name, value] of Object.entries(variables)) root.style.setProperty(name, value)
    return () => { for (const name of Object.keys(variables)) root.style.removeProperty(name) }
  }, [colors, roles, dark])
}
