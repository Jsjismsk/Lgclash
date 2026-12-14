import type { ComponentType } from "react"

declare const HalftoneReveal: ComponentType<{
  src?: string
  fit?: "contain" | "cover"
  mode?: "mono" | "duotone" | "color"
  cellSize?: number
  inkColor?: string
  accentColor?: string
  paperColor?: string
  revealRadius?: number
  wander?: boolean
  clickBurst?: boolean
}>

export default HalftoneReveal
