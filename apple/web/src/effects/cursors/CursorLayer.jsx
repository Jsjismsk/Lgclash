import { Component, useEffect, useLayoutEffect, useState } from "react"
import { normalizeCursorEffect } from "./catalog"
import Crosshair from "./vendor/Crosshair"
import GlowCursor from "./vendor/GlowCursor"
import Ribbons from "./vendor/Ribbons"
import TargetCursor from "./vendor/TargetCursor"
import "./cursor-effects.css"

const animatedPointer = "(any-hover: hover) and (any-pointer: fine) and (prefers-reduced-motion: no-preference)"
const interactive = "a[href], button:not(:disabled), [role=button], [role=switch], [role=tab], [role=option], select"

class CursorBoundary extends Component {
  state = { unavailable: false }

  static getDerivedStateFromError() {
    return { unavailable: true }
  }

  render() {
    return this.state.unavailable ? null : this.props.children
  }
}

export function CursorLayer({ effect, dark }) {
  const selected = normalizeCursorEffect(effect)
  const [animate, setAnimate] = useState(() => matchMedia(animatedPointer).matches)

  useLayoutEffect(() => {
    // A custom CSS cursor stays above popovers and retains an exact hotspot.
    // Only its decorative effects need to be drawn by the page.
    const root = document.documentElement
    root.dataset.lgclashCursor = selected
    return () => { delete root.dataset.lgclashCursor }
  }, [selected])

  useEffect(() => {
    const query = matchMedia(animatedPointer)
    const update = () => setAnimate(query.matches)
    update()
    query.addEventListener("change", update)
    return () => query.removeEventListener("change", update)
  }, [])

  if (!animate || selected === "glass") return null

  const colors = dark ? ["#cfbbff", "#9ccade"] : ["#6550a2", "#6396ac"]
  const [lilac, aqua] = colors
  const effects = {
    glow: <GlowCursor color={lilac} secondaryColor={aqua} glow={0.78} trailWidth={2} intensity={0.85} clickBurst={false} theme={dark ? "dark" : "light"} />,
    ribbons: <Ribbons colors={colors} thickness={9} length={0.8} softness={0.22} spread={7} opacity={0.66} fade />,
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
