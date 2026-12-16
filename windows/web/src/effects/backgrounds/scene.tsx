import { Component, memo, Suspense, useEffect, useState } from "react"
import { FrameBudget, sceneRatio } from "../graphics"
import { SceneSurface } from "../SceneSurface"
import { isWindowResizing, subscribeWindowSizing } from "../windowSizing"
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
type SceneProps = StillProps & { colors: string[] }

export function backgroundFrame(name: Effect, dark: boolean) {
  return frames[`../../../../../src/assets/backgrounds/${name}-${dark ? "dark" : "light"}.webp`]
}

export function StillScene({ name, dark }: StillProps) {
  return <img className="wallpaper-still" src={backgroundFrame(name, dark)} alt="" />
}

class SceneBoundary extends Component<SceneProps & { ratio: number; cinematic: boolean }, { failed: boolean }> {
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
    const { name, dark, colors, ratio, cinematic } = this.props
    const webGPUScene = name === "AeroShards" || name === "ShapeWaves"
    if (webGPUScene && (this.state.failed || !navigator.gpu)) {
      return (
        <div className="wallpaper-scene">
          <CanvasScene name={name} colors={colors} dpr={ratio} />
        </div>
      )
    }
    if (this.state.failed) {
      return <StillScene name={name} dark={dark} />
    }
    return (
      <div className="wallpaper-scene" ref={this.watch}>
        <EffectScene name={name} dark={dark} colors={colors} full cinematic={cinematic}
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
  const cinematic = graphics === "full"
  const animated = !reduced && graphics !== "static"
  const [ratio, setRatio] = useState(() => sceneRatio(innerWidth, innerHeight, cinematic, name === "SoftAurora", 0))
  useEffect(() => {
    if (!animated) return
    const budget = new FrameBudget()
    let frame = 0
    const measure = () => setRatio(sceneRatio(innerWidth, innerHeight, cinematic, name === "SoftAurora", budget.level))
    const sample = (now: number) => {
      if (budget.sample(now)) measure()
      frame = requestAnimationFrame(sample)
    }
    const sync = () => {
      cancelAnimationFrame(frame)
      budget.resetSample()
      if (document.hidden || isWindowResizing()) return
      measure()
      frame = requestAnimationFrame(sample)
    }
    const unsubscribe = subscribeWindowSizing(sync)
    document.addEventListener("visibilitychange", sync)
    sync()
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener("visibilitychange", sync)
      unsubscribe()
    }
  }, [animated, cinematic, name])
  if (!animated) return <StillScene name={name} dark={dark} />
  return (
    <Suspense fallback={<StillScene name={name} dark={dark} />}>
      <SceneSurface>
        <SceneBoundary key={name} name={name} dark={dark} colors={colors} ratio={ratio} cinematic={cinematic} />
      </SceneSurface>
    </Suspense>
  )
})
