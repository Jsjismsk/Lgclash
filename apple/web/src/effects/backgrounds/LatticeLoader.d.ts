import type { ComponentType, CSSProperties } from "react"

export interface LatticeLoaderProps {
  status?: "working" | "done" | "error"
  label?: string
  doneLabel?: string
  errorLabel?: string
  pattern?: string | { cells: (number | null)[]; loop?: number; scale?: number; lit?: number }
  grid?: 3 | 4
  shape?: "square" | "round"
  color?: string
  doneColor?: string
  errorColor?: string
  cellSize?: number
  gap?: number
  fontSize?: number
  step?: number
  idleOpacity?: number
  glow?: boolean
  glowColor?: string
  showTimer?: boolean
  elapsed?: number
  className?: string
  style?: CSSProperties
}

declare const LatticeLoader: ComponentType<LatticeLoaderProps>
export default LatticeLoader
