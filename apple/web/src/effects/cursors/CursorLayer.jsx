import { Component, useEffect, useState } from "react"
import BlobCursor from "./vendor/BlobCursor"
import ClickSpark from "./vendor/ClickSpark"
import Crosshair from "./vendor/Crosshair"
import CursorGrid from "./vendor/CursorGrid"
import GhostCursor from "./vendor/GhostCursor"
import GlowCursor from "./vendor/GlowCursor"
import ImageTrail from "./vendor/ImageTrail"
import MetaBalls from "./vendor/MetaBalls"
import PixelTrail from "./vendor/PixelTrail"
import Ribbons from "./vendor/Ribbons"
import SplashCursor from "./vendor/SplashCursor"
import SwarmCursor from "./vendor/SwarmCursor"
import TargetCursor from "./vendor/TargetCursor"
import TextCursor from "./vendor/TextCursor"
import aurora from "../../../../../src/assets/backgrounds/Aurora-dark.webp?inline"
import lightfall from "../../../../../src/assets/backgrounds/Lightfall-dark.webp?inline"
import colorshift from "../../../../../src/assets/backgrounds/ColorBends-dark.webp?inline"
import "./cursor-effects.css"

const photos = [aurora, lightfall, colorshift]
const interactive = "a, button, [role=button], [role=switch], [role=tab], select"
const bright = ["#b8a0ff", "#ed87bd", "#86d9fa"]
const darkInk = ["#6c39c8", "#cd5490", "#3677bd"]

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
  const [reduced, setReduced] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches)
  useEffect(() => {
    const query = matchMedia("(prefers-reduced-motion: reduce)")
    const update = () => setReduced(query.matches)
    query.addEventListener("change", update)
    return () => query.removeEventListener("change", update)
  }, [])

  if (effect === "system" || reduced) return null

  const colors = dark ? bright : darkInk
  const [lilac, pink, ice] = colors
  const theme = dark ? "dark" : "light"
  const scenes = {
    blob: <BlobCursor color={lilac} material="jelly" size={68} morph={0.35} trail={14} hideCursor={false} />,
    spark: <ClickSpark sparkColor={colors} shape="star" sparkCount={14} sparkSize={11} sparkRadius={42} glow={0.8} ring />,
    crosshair: <Crosshair color={lilac} lineStyle="dashed" targetSelector={interactive} gap={8} />,
    grid: <CursorGrid color={lilac} gridColor={lilac} gridOpacity={0.015} fillOpacity={0.12} cellSize={28} lightMode={!dark} />,
    ghost: <GhostCursor color={lilac} brightness={1.2} size={65} bloomStrength={0.85} theme={theme} />,
    glow: <GlowCursor color={lilac} secondaryColor={pink} glow={1.5} trailWidth={3.6} theme={theme} />,
    image: <ImageTrail items={photos} size={104} aspectRatio={1.2} threshold={80} drift={0.4} tilt={0.8} />,
    meta: <MetaBalls color={lilac} cursorBallColor={pink} ballCount={8} animationSize={18} variant="contour" enableTransparency />,
    pixel: <PixelTrail color={lilac} trailColor={pink} gridSize={68} maxAge={500} glow={0.75} sparkle={0.32} clickBurst />,
    ribbons: <Ribbons colors={colors} thickness={15} length={1.5} softness={0.25} spread={11} wave={0.2} fade />,
    splash: <SplashCursor colors={colors} rainbow={false} glow={0.45} size={0.75} trail={1.15} theme={theme} />,
    swarm: <SwarmCursor color={lilac} accentColor={ice} count={850} spread={64} idle="hide" targets={interactive} lightMode={!dark} />,
    target: <TargetCursor cursorColor={lilac} cursorColorOnTarget={pink} targetSelector={interactive} blendMode="normal" showLabel={false} />,
    text: <TextCursor text="Lgclash" mode="ribbon" spacing={68} fontSize={19} color={lilac} />,
  }

  return (
    <CursorBoundary key={effect}>
      <div className="cursor-effects-layer" aria-hidden="true" data-active-cursor={effect}>
        {scenes[effect]}
      </div>
    </CursorBoundary>
  )
}
