import type { ComponentType } from "react"

declare const SplitText: ComponentType<{
  text: string
  tag?: "span" | "p" | "h1"
  textAlign?: "left" | "center" | "right"
  trigger?: "view" | "load" | "hover" | "click"
  effect?: "fade" | "blur" | "flip" | "pop" | "skew" | "wave" | "rise"
  hoverEffect?: "lift" | "wave" | "none"
  duration?: number
  delay?: number
}>
export default SplitText
