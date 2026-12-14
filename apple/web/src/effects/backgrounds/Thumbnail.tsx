import { Component, memo, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import CanvasScene from "../../../../../src/theme/CanvasScene"
import { EffectScene } from "../../../../../src/theme/effects"
import type { Effect } from "../../../../../src/theme/backgroundCatalog"
import type { PreviewRenderer } from "../../../../../src/theme/previewRenderer"

type Scene = { name: Effect; dark: boolean; colors: string[]; renderer: PreviewRenderer }

// Three and OGL need native context capabilities that aren’t exposed by the
// shared preview renderer. Only these visible previews use a dedicated WebGL context.
const independentGraphics = new Set<Effect>(["ColorBends", "Hyperspeed", "EvilEye", "MicroSlats", "PatternWaves"])

class PreviewBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    return this.state.failed ? null : this.props.children
  }
}

function LiveScene({ name, dark, colors, renderer, onFrame }: Scene & {
  onFrame?: (host: HTMLDivElement) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const release = useRef<() => void>(undefined)
  const [failed, setFailed] = useState(false)
  const fail = useCallback(() => setFailed(true), [])

  // This layout effect runs once the lazy scene is in the DOM and before
  // the scene’s passive effect asks its canvas for a drawing context.
  useLayoutEffect(() => {
    const root = host.current
    if (!root || failed) return
    const canvas = root.querySelector("canvas")
    release.current = canvas ? renderer.attach(canvas, {
      shared: !independentGraphics.has(name),
      captureFrame: Boolean(onFrame),
    }) : undefined
    root.addEventListener("webglcontextcreationerror", fail, true)
    root.addEventListener("webglcontextlost", fail, true)
    return () => {
      root.removeEventListener("webglcontextcreationerror", fail, true)
      root.removeEventListener("webglcontextlost", fail, true)
    }
  }, [renderer, name, onFrame, fail, failed])

  useEffect(() => {
    const root = host.current
    if (!root || failed) return
    const detach = release.current
    const cancel = onFrame && renderer.whenReady(root, () => onFrame(root))
    return () => {
      cancel?.()
      // Scene effects delete programs during passive cleanup, sometimes in a microtask.
      if (detach) setTimeout(detach, 0)
    }
  }, [renderer, onFrame, failed])

  if (failed) return null
  return <div ref={host} className="wallpaper-live-preview">
    {name === "AeroShards" || name === "ShapeWaves"
      ? <CanvasScene name={name} colors={colors} dpr={1} />
      : <EffectScene name={name} dark={dark} colors={colors} thumbnail onError={fail} />}
  </div>
}

// Paint a still with the exact palette as well, then release the animated scene.
function FirstFrame(scene: Scene) {
  const output = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  const capture = useCallback((host: HTMLDivElement) => {
    const target = output.current
    if (!target) return
    const canvas = host.querySelector("canvas")
    if (canvas) {
      const still = document.createElement("canvas")
      const bounds = host.getBoundingClientRect()
      const rect = canvas.getBoundingClientRect()
      const scale = Math.min(window.devicePixelRatio, 2)
      if (!bounds.width || !bounds.height || !canvas.width || !canvas.height) return
      still.width = Math.max(1, Math.round(bounds.width * scale))
      still.height = Math.max(1, Math.round(bounds.height * scale))
      const context = still.getContext("2d")
      if (!context) return
      context.drawImage(canvas, (rect.left - bounds.left) * scale, (rect.top - bounds.top) * scale, rect.width * scale, rect.height * scale)
      target.replaceChildren(still)
    } else {
      // Grid Motion and Shape Grid draw into the DOM rather than a canvas.
      if (!host.childElementCount) return
      target.replaceChildren(...Array.from(host.children, (child) => child.cloneNode(true)))
    }
    setReady(true)
  }, [])

  return <>
    <div ref={output} className="wallpaper-live-preview wallpaper-frozen-preview" data-preview-frozen={ready || undefined} />
    {!ready && <LiveScene {...scene} onFrame={capture} />}
  </>
}

export const WallpaperThumbnail = memo(function WallpaperThumbnail({ reduced, ...scene }: Scene & { reduced: boolean }) {
  const outer = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(false)
  const { renderer } = scene

  useEffect(() => {
    const tile = outer.current
    if (!tile) return
    let cancel: (() => void) | undefined
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        cancel = renderer.schedule(tile, () => {
          cancel = undefined
          setActive(true)
        })
      } else {
        cancel?.()
        cancel = undefined
        setActive(false)
      }
    })
    observer.observe(tile)
    return () => {
      observer.disconnect()
      cancel?.()
    }
  }, [renderer])

  return <div ref={outer} className="wallpaper-thumbnail" aria-hidden="true" data-glass-skip="">
    {active && <Suspense fallback={null}>
      <PreviewBoundary key={scene.name}>
        {reduced
          ? <FirstFrame key={`${scene.dark}/${scene.colors.join()}`} {...scene} />
          : <LiveScene {...scene} />}
      </PreviewBoundary>
    </Suspense>}
  </div>
})
