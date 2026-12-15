import { Component, memo, Suspense, useEffect, useState } from "react"
import { wallpaperRatio } from "../graphics"
import { useVisualEffects } from "../library/preferences"
import CanvasScene from "../../../../../src/theme/CanvasScene"
import { EffectScene } from "../../../../../src/theme/effects"
import type { Effect } from "../../../../../src/theme/backgroundCatalog"

const frames = import.meta.glob<string>("../../../../../src/assets/backgrounds/*.webp", {
  eager: true,
  query: "?url&no-inline",
  import: "default",
})

type StillProps = { name: Effect; dark: boolean }
type SceneProps = StillProps & { colors: string[]; ratio?: number }

export function backgroundFrame(name: Effect, dark: boolean) {
  return frames[`../../../../../src/assets/backgrounds/${name}-${dark ? "dark" : "light"}.webp`]
}

export function StillScene({ name, dark }: StillProps) {
  return <img className="wallpaper-still" src={backgroundFrame(name, dark)} alt="" />
}

class SceneBoundary extends Component<SceneProps, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  fail = () => this.setState({ failed: true })

  watch = (node: HTMLDivElement | null) => {
    if (!node) return
    node.addEventListener("webglcontextlost", this.fail, true)
    node.addEventListener("webglcontextcreationerror", this.fail, true)
    return () => {
      node.removeEventListener("webglcontextlost", this.fail, true)
      node.removeEventListener("webglcontextcreationerror", this.fail, true)
    }
  }

  render() {
    const { name, dark, colors, ratio } = this.props
    const webGPUScene = name === "AeroShards" || name === "ShapeWaves"
    if (webGPUScene && (this.state.failed || !navigator.gpu)) {
      return (
        <div className="wallpaper-scene">
          <CanvasScene name={name} colors={colors} dpr={ratio ?? window.devicePixelRatio} />
        </div>
      )
    }
    if (this.state.failed) {
      return <StillScene name={name} dark={dark} />
    }
    return (
      <div className="wallpaper-scene" ref={this.watch}>
        <EffectScene name={name} dark={dark} colors={colors} full cinematic={ratio === undefined}
          maxDevicePixelRatio={ratio} onError={this.fail} />
      </div>
    )
  }
}

export function useReducedMotion() {
  const [reduced, setReduced] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches)
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)")
    const update = () => setReduced(media.matches)
    update()
    media.addEventListener("change", update)
    return () => media.removeEventListener("change", update)
  }, [])
  return reduced
}

export const WallpaperScene = memo(function WallpaperScene({ name, dark, colors }: SceneProps) {
  const { graphics } = useVisualEffects()
  const reduced = useReducedMotion()
  const [ratio, setRatio] = useState(() => wallpaperRatio(innerWidth, innerHeight))
  useEffect(() => {
    if (graphics !== "balanced") return
    let timer = 0
    const measure = () => setRatio(wallpaperRatio(innerWidth, innerHeight))
    const resize = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(measure, 160)
    }
    measure()
    window.addEventListener("resize", resize)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener("resize", resize)
    }
  }, [graphics])
  if (reduced || graphics === "static") return <StillScene name={name} dark={dark} />
  return (
    <Suspense fallback={<StillScene name={name} dark={dark} />}>
      <SceneBoundary key={name} name={name} dark={dark} colors={colors} ratio={graphics === "balanced" ? ratio : undefined} />
    </Suspense>
  )
})
