import { Component, useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { bindPersistentLayer } from "@ui-sdk/core"
import { normalizeCursorEffect } from "./catalog"
import { useVisualEffects } from "../library/preferences"
import Crosshair from "./vendor/Crosshair"
import GlowCursor from "./vendor/GlowCursor"
import Ribbons from "./vendor/Ribbons"
import TargetCursor from "./vendor/TargetCursor"
import { blendColor, paletteRoles, readableColor } from "../palette/theme"
import glass from "./artwork/glass.svg?raw"
import glow from "./artwork/glow.svg?raw"
import target from "./artwork/target.svg?raw"
import crosshair from "./artwork/crosshair.svg?raw"
import textPointer from "./artwork/text.svg?raw"
import "./cursor-effects.css"

const finePointer = "(any-hover: hover) and (any-pointer: fine)"
// A glyph inside a control or an icon chip should not shrink the frame.
const controls = [
  "a[href]", "button", "input:not([type=hidden])", "textarea", "select", "summary", "[contenteditable=true]",
  "[role=button]", "[role=switch]", "[role=tab]", "[role=radio]", "[role=checkbox]", "[role=option]",
  "[role=combobox]", "[role=menuitem]", ".glass-setting-range > :first-child", ".palette-plane", ".palette-hue",
].join(",")
const icons = "[data-slot=empty-icon], .apple-view-icon, .reflective-profile-icon, .platform-glyph, .metric-icon"
const details = [
  icons, `svg.lucide:not(:is(${icons}) *)`, ".masked-heading__measure", "h1:not(.masked-heading)", "h2", "h3", "[role=heading]",
  "[data-slot=card-title]", "[data-slot=field-label]", "[data-slot=empty-title]", "[data-slot=alert-title]",
  ".nav-heading", ".shell-breadcrumb", ".hero-kicker", ".state-pill", ".metric-label", ".tun-control-caption strong",
].join(",")
const hoverTargets = `${controls}, :is(${details}):not(:is(${controls}) *)`

const pointerArtwork = {
  glass: [glass, "5 3"], glow: [glow, "11 11"],
  target: [target, "10 10"], crosshair: [crosshair, "11 11"],
}

const artworkInks = /#(?:a58ae6|e6d8ff|b39dff|ece4ff|dbcafb|f1e8ff)/gi
const artworkEdges = /#(?:2d2342|453166|32264a|312544)/gi

function pointerURL(svg, position, highlight, outline) {
  const themed = svg.replace(artworkInks, highlight).replace(artworkEdges, outline)
  return `url("data:image/svg+xml,${encodeURIComponent(themed)}") ${position}, none`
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

// Ribbons deliberately hides the native pointer. Keep a short, event-driven
// trail when the full-screen WebGL surface is disabled or unavailable.
function SimpleTrail({ color }) {
  const path = useRef(null)
  useEffect(() => {
    let points = []
    let frame = 0
    function paint(now) {
      points = points.filter((point) => now - point.time < 100)
      path.current?.setAttribute("points", points.map((point) => point.xy).join(" "))
      frame = points.length ? requestAnimationFrame(paint) : 0
    }
    function move(event) {
      points.push({ xy: `${event.clientX},${event.clientY}`, time: performance.now() })
      if (!frame) frame = requestAnimationFrame(paint)
    }
    window.addEventListener("pointermove", move, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("pointermove", move)
    }
  }, [])
  return <svg width="100%" height="100%">
    <polyline ref={path} stroke={color} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
  </svg>
}

export function CursorLayer({ effect, dark, colors }) {
  const selected = normalizeCursorEffect(effect)
  const { graphics } = useVisualEffects()
  const idleGlow = selected === "glow" && graphics === "static"
  const layer = useRef(null)
  const [primary, , , light, cool, , deep] = paletteRoles(colors)
  const tint = blendColor(primary, light, 0.28)
  const outline = readableColor(deep, false)
  const [hasPointer, setHasPointer] = useState(() => matchMedia(finePointer).matches)
  const [reduced, setReduced] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches)

  useLayoutEffect(() => {
    // Glass dialogs use the browser's top layer, above even a fixed z-index.
    const node = layer.current
    if (!node) return
    const release = bindPersistentLayer(node)
    node.showPopover?.()
    return () => {
      if (node.isConnected) node.hidePopover?.()
      release()
    }
  }, [selected, hasPointer, reduced, idleGlow])

  useLayoutEffect(() => {
    // A custom CSS cursor stays above popovers and retains an exact hotspot.
    // Only its decorative effects need to be drawn by the page.
    const root = document.documentElement
    root.dataset.lgclashCursor = selected
    if (selected !== "ribbons") {
      const [svg, position] = pointerArtwork[selected]
      root.style.setProperty("--lgclash-pointer", pointerURL(svg, position, tint, outline))
      root.style.setProperty("--lgclash-text-pointer", pointerURL(textPointer, "8 11", tint, outline))
    }
    return () => {
      delete root.dataset.lgclashCursor
      root.style.removeProperty("--lgclash-pointer")
      root.style.removeProperty("--lgclash-text-pointer")
    }
  }, [selected, tint, outline])

  useEffect(() => {
    const query = matchMedia(finePointer)
    const motion = matchMedia("(prefers-reduced-motion: reduce)")
    const update = () => {
      setHasPointer(query.matches)
      setReduced(motion.matches)
    }
    update()
    query.addEventListener("change", update)
    motion.addEventListener("change", update)
    return () => {
      query.removeEventListener("change", update)
      motion.removeEventListener("change", update)
    }
  }, [])

  if (!hasPointer || selected === "glass" || idleGlow || (reduced && selected === "glow")) return null

  const lilac = readableColor(primary, dark)
  const aqua = readableColor(cool, dark)
  const effects = {
    glow: <GlowCursor color={lilac} secondaryColor={aqua} glow={0.78} trailWidth={2} intensity={0.85} clickBurst={false}
      quality={graphics === "balanced" ? "low" : "medium"} linger={0.55}
      maxDevicePixelRatio={graphics === "balanced" ? 0.75 : 1} theme={dark ? "dark" : "light"} />,
    ribbons: graphics === "static" ? <SimpleTrail color={lilac} /> : <Ribbons dpr={graphics === "balanced" ? 1 : undefined}
      colors={[lilac, aqua]} thickness={9} length={reduced ? 0.45 : 0.8} softness={0.22}
      stiffness={0.92} bounce={0} spread={reduced ? 0 : 5} opacity={0.88} fade />,
    target: <TargetCursor portalContainer={layer} cursorColor={lilac} cursorColorOnTarget={aqua} targetSelector={hoverTargets} blendMode="normal"
      dotSize={0} cornerSize={11} padding={5} size={25} spinDuration={0} thickness={1.7} parallaxOn={false} matchRadius={false}
      hideDefaultCursor={false} showLabel={false} />,
    crosshair: <Crosshair color={lilac} lineStyle="dotted" targetEffect="lock" targetSelector={hoverTargets} opacity={0.82} gap={9} fade={0.8}
      showCoordinates={false} clickPulse={false} hideCursor={false} />,
  }

  return createPortal(
    <CursorBoundary key={`${selected}:${reduced}`}>
      <div ref={layer} popover="manual" className="cursor-effects-layer" aria-hidden="true" data-glass-skip="" data-active-cursor={selected}>
        {effects[selected]}
      </div>
    </CursorBoundary>, document.body
  )
}
