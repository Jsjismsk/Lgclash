import { SlidersHorizontal } from "lucide-react"
import { useReducedMotion } from "@/effects/backgrounds/scene"
import { blendColor } from "@/effects/palette/theme"
import MetallicPaint from "./MetallicPaint"
import appearanceIcon from "./appearance-sliders.svg?inline"

export function MetallicToolbarIcon({ color, dark }: { color: string; dark: boolean }) {
  const reduced = useReducedMotion()
  return (
    <span className="metallic-toolbar-icon" aria-hidden="true">
      <SlidersHorizontal className="metallic-toolbar-fallback" />
      <MetallicPaint imageSrc={appearanceIcon} color={blendColor(color, "#ffffff", dark ? 0.45 : 0.13)}
        density={2.55} softness={0.14} dispersion={0.22} speed={0.74} scale={0.94}
        mouseTilt={reduced ? 0 : 0.23} lightMode={!dark} intro={false} paused={reduced} />
    </span>
  )
}
