import type { ComponentType } from "react"

declare const DitherVeil: ComponentType<{
  src?: string
  fit?: "contain" | "cover"
  pixelSize?: number
  inkColor?: string
  paperColor?: string
  revealRadius?: number
  rimColor?: string
  rim?: number
  wander?: boolean
  clickBurst?: boolean
}>

export default DitherVeil
