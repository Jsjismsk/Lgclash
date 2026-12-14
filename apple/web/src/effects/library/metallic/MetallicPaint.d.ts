import type { ComponentType } from "react"

declare const MetallicPaint: ComponentType<{
  imageSrc: string
  color?: string
  density?: number
  softness?: number
  dispersion?: number
  speed?: number
  scale?: number
  dpr?: number
  mouseTilt?: number
  lightMode?: boolean
  intro?: boolean
  paused?: boolean
}>

export default MetallicPaint
