import { useEffect, useRef, useState } from "react"
import { SlidersHorizontal } from "lucide-react"
import appMark from "../../../../../../src/assets/icon.webp?inline"
import { useReducedMotion } from "@/effects/backgrounds/scene"
import { blendColor } from "@/effects/palette/theme"
import MetallicPaint from "./MetallicPaint"
import appearanceIcon from "./appearance-sliders.svg?inline"

type IconProps = { color: string; dark: boolean }

export function MetallicBrandIcon({ color, dark }: IconProps) {
  const reduced = useReducedMotion()
  const host = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)

  // The sidebar and compact header coexist. Only allocate the visible mark's WebGL surface.
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setVisible(entry.contentRect.width > 0))
    observer.observe(host.current!)
    return () => observer.disconnect()
  }, [])

  return (
    <span ref={host} className="metallic-brand-icon" aria-hidden="true">
      <img className="metallic-toolbar-fallback" src={appMark} alt="" draggable={false} />
      {visible && <MetallicPaint imageSrc={appMark} color={blendColor(color, "#ffffff", dark ? 0.65 : 0.42)}
        density={1.8} softness={0.11} dispersion={0.32} speed={1.12} scale={1} dpr={4}
        mouseTilt={reduced ? 0 : 0.5} lightMode={!dark} intro={false} paused={reduced} />}
    </span>
  )
}

export function MetallicToolbarIcon({ color, dark }: IconProps) {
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
