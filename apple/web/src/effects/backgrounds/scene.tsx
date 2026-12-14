import { Component, memo, Suspense, useEffect, useState } from "react"
import CanvasScene from "../../../../../src/theme/CanvasScene"
import { EffectScene } from "../../../../../src/theme/effects"
import type { Effect } from "../../../../../src/theme/backgroundCatalog"

const frames = import.meta.glob<string>("../../../../../src/assets/backgrounds/*.webp", {
  eager: true,
  query: "?url&no-inline",
  import: "default",
})

const applePalette = ["#8867eb", "#a989fd", "#d3c3ff", "#fce0ec", "#eda5cc", "#89c4ff", "#423d9e"]

type SceneProps = { name: Effect; dark: boolean }

export function backgroundFrame(name: Effect, dark: boolean) {
  return frames[`../../../../../src/assets/backgrounds/${name}-${dark ? "dark" : "light"}.webp`]
}

function StillScene({ name, dark }: SceneProps) {
  return <img className="wallpaper-still" src={backgroundFrame(name, dark)} alt="" />
}

let canDrawWebGL: boolean | undefined

function supportsWebGL() {
  if (canDrawWebGL === undefined) {
    const gl = document.createElement("canvas").getContext("webgl2")
    canDrawWebGL = Boolean(gl)
    gl?.getExtension("WEBGL_lose_context")?.loseContext()
  }
  return canDrawWebGL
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
    const { name, dark } = this.props
    const webGPUScene = name === "AeroShards" || name === "ShapeWaves"
    if (webGPUScene && (this.state.failed || !navigator.gpu)) {
      return (
        <div className="wallpaper-scene">
          <CanvasScene name={name} colors={applePalette} dpr={window.devicePixelRatio} />
        </div>
      )
    }
    const webGLScene = name !== "DotGrid" && name !== "GridMotion" && name !== "ShapeGrid" && !webGPUScene
    if (this.state.failed || (webGLScene && !supportsWebGL())) {
      return <StillScene name={name} dark={dark} />
    }
    return (
      <div className="wallpaper-scene" ref={this.watch}>
        <EffectScene name={name} dark={dark} colors={applePalette} full cinematic onError={this.fail} />
      </div>
    )
  }
}

function useReducedMotion() {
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

export const WallpaperScene = memo(function WallpaperScene({ name, dark }: SceneProps) {
  if (useReducedMotion()) return <StillScene name={name} dark={dark} />
  return (
    <Suspense fallback={<StillScene name={name} dark={dark} />}>
      <SceneBoundary key={name} name={name} dark={dark} />
    </Suspense>
  )
})
