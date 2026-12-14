import { Component, useEffect, useLayoutEffect, useState } from "react"
import { normalizeCursorEffect } from "./catalog"
import Crosshair from "./vendor/Crosshair"
import GlowCursor from "./vendor/GlowCursor"
import Ribbons from "./vendor/Ribbons"
import TargetCursor from "./vendor/TargetCursor"
import { blendColor, paletteRoles, readableColor } from "../palette/theme"
import glass from "./artwork/glass.svg?raw"
import glow from "./artwork/glow.svg?raw"
import ribbons from "./artwork/ribbons.svg?raw"
import target from "./artwork/target.svg?raw"
import crosshair from "./artwork/crosshair.svg?raw"
import textPointer from "./artwork/text.svg?raw"
import "./cursor-effects.css"

const animatedPointer = "(any-hover: hover) and (any-pointer: fine) and (prefers-reduced-motion: no-preference)"
const interactive = "a[href], button:not(:disabled), [role=button], [role=switch], [role=tab], [role=option], select"

const pointerArtwork = {
  glass: [glass, "5 3"], glow: [glow, "11 11"], ribbons: [ribbons, "4 4"],
  target: [target, "10 10"], crosshair: [crosshair, "11 11"],
}

const artworkInks = /#(?:a58ae6|e6d8ff|b39dff|ece4ff|f6eaff|90ccdf|dbcafb|f1e8ff)/gi
const artworkEdges = /#(?:2d2342|453166|2c3d54|32264a|312544)/gi

function pointerURL(svg, position, highlight, outline) {
  const themed = svg.replace(artworkInks, highlight).replace(artworkEdges, outline)
  return `url("data:image/svg+xml,${encodeURIComponent(themed)}") ${position}`
}

class CursorBoundary extends Component {
  state = { unavailable: false }

  static getDerivedStateFromError() {
    return { unavailable: true }
  }

  render() {
    return this.state.unavailable ? null : this.props.children
  }
}

export function CursorLayer({ effect, dark, colors }) {
  const selected = normalizeCursorEffect(effect)
  const [primary, , , light, cool, , deep] = paletteRoles(colors)
  const tint = blendColor(primary, light, 0.28)
  const outline = readableColor(deep, false)
  const [animate, setAnimate] = useState(() => matchMedia(animatedPointer).matches)

  useLayoutEffect(() => {
    // A custom CSS cursor stays above popovers and retains an exact hotspot.
    // Only its decorative effects need to be drawn by the page.
    const root = document.documentElement
    root.dataset.lgclashCursor = selected
    const [svg, position] = pointerArtwork[selected]
    root.style.setProperty("--lgclash-pointer", pointerURL(svg, position, tint, outline))
    root.style.setProperty("--lgclash-text-pointer", pointerURL(textPointer, "8 11", tint, outline))
    return () => {
      delete root.dataset.lgclashCursor
      root.style.removeProperty("--lgclash-pointer")
      root.style.removeProperty("--lgclash-text-pointer")
    }
  }, [selected, tint, outline])

  useEffect(() => {
    const query = matchMedia(animatedPointer)
    const update = () => setAnimate(query.matches)
    update()
    query.addEventListener("change", update)
    return () => query.removeEventListener("change", update)
  }, [])

  if (!animate || selected === "glass") return null

  const lilac = readableColor(primary, dark)
  const aqua = readableColor(cool, dark)
  const effects = {
    glow: <GlowCursor color={lilac} secondaryColor={aqua} glow={0.78} trailWidth={2} intensity={0.85} clickBurst={false} theme={dark ? "dark" : "light"} />,
    ribbons: <Ribbons colors={[lilac, aqua]} thickness={9} length={0.8} softness={0.22} spread={7} opacity={0.66} fade />,
    target: <TargetCursor cursorColor={lilac} cursorColorOnTarget={aqua} targetSelector={interactive} blendMode="normal"
      dotSize={0} cornerSize={9} padding={3} size={23} spinDuration={0} thickness={1} hideDefaultCursor={false} showLabel={false} />,
    crosshair: <Crosshair color={lilac} lineStyle="dotted" targetEffect="none" opacity={0.42} gap={9} fade={0.8}
      showCoordinates={false} clickPulse={false} hideCursor={false} />,
  }

  return (
    <CursorBoundary key={selected}>
      <div className="cursor-effects-layer" aria-hidden="true" data-active-cursor={selected}>
        {effects[selected]}
      </div>
    </CursorBoundary>
  )
}
