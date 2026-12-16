import { Component, memo, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { useI18n } from "@/i18n"
import CanvasScene from "../../../../../src/theme/CanvasScene"
import { EffectScene } from "../../../../../src/theme/effects"
import type { Effect } from "../../../../../src/theme/backgroundCatalog"
import type { PreviewRenderer } from "../../../../../src/theme/previewRenderer"
import LatticeLoader from "./LatticeLoader"
import { StillScene as WallpaperStill } from "./scene"
import type { PreviewQueue } from "./PreviewQueue"

export type PreviewTheme = { key: string; dark: boolean; colors: string[]; reduced: boolean }
type Scene = { name: Effect; theme: PreviewTheme; renderer: PreviewRenderer }
type PreviewJob = { theme: PreviewTheme; finish: (painted: boolean) => void }
type FrameReader = (scene: HTMLDivElement) => void

// Three/OGL and scenes with deferred shader cleanup need native contexts.
// A virtual context can't service a final program deletion after disposal.
const independentGraphics = new Set<Effect>([
  "ColorBends", "Hyperspeed", "EvilEye", "MicroSlats", "PatternWaves",
  "Antigravity", "FloatingLines", "GradientASCII", "HoloMosaic", "LineSpiral",
  "MagicRings", "MagnetLines", "NeonGlyphs", "Topography", "Ballpit", "Prism",
])
const previewTimeout = 8000

class PreviewBoundary extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch() {
    this.props.onError()
  }

  render() {
    return this.state.failed ? null : this.props.children
  }
}

// A native context can need a few more frames than the shared compositor.
// Keep the loader over the blank scene until the canvas contains visible pixels.
function waitForPixels(renderer: PreviewRenderer, host: HTMLDivElement, read: FrameReader) {
  const probe = document.createElement("canvas")
  probe.width = probe.height = 6
  const context = probe.getContext("2d", { willReadFrequently: true })
  let frame = 0
  let previous = -Infinity
  const scan = (now: number) => {
    if (!host.isConnected) return
    const canvas = host.querySelector("canvas")
    const row = !canvas && host.querySelector<HTMLElement>(".grid-motion__row")
    const image = !canvas && host.querySelector("img")
    if ((row && row.style.transform) || (image && image.complete && image.naturalWidth)) {
      read(host)
      return
    }

    if (canvas?.width && canvas.height && now - previous >= 40) {
      previous = now
      if (!context) {
        read(host)
        return
      }
      context.clearRect(0, 0, 6, 6)
      context.drawImage(canvas, 0, 0, 6, 6)
      const sample = context.getImageData(0, 0, 6, 6).data
      if (sample.some((value, index) => index % 4 === 3 && value > 0)) {
        read(host)
        return
      }
    }
    frame = requestAnimationFrame(scan)
  }
  const cancel = renderer.whenReady(host, () => scan(performance.now()))
  return () => {
    cancel()
    cancelAnimationFrame(frame)
  }
}

function LiveScene({ name, theme, renderer, onFrame, onError }: Scene & {
  onFrame?: FrameReader
  onError: () => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const release = useRef<() => void>(undefined)

  // This runs before the scene asks for its canvas context in a passive effect.
  useLayoutEffect(() => {
    const root = host.current
    if (!root) return
    const canvas = root.querySelector("canvas")
    release.current = canvas ? renderer.attach(canvas, {
      shared: !independentGraphics.has(name),
      captureFrame: independentGraphics.has(name),
    }) : undefined
    root.addEventListener("webglcontextcreationerror", onError, true)
    root.addEventListener("webglcontextlost", onError, true)
    return () => {
      root.removeEventListener("webglcontextcreationerror", onError, true)
      root.removeEventListener("webglcontextlost", onError, true)
    }
  }, [renderer, name, onError])

  useEffect(() => {
    const detach = release.current
    // Let the child finish deleting programs and ignore a Strict Mode
    // cleanup if the same canvas has since been attached again.
    return () => { if (detach) setTimeout(() => { if (release.current === detach) detach() }, 0) }
  }, [renderer, name])

  useEffect(() => {
    const root = host.current
    return root && onFrame ? waitForPixels(renderer, root, onFrame) : undefined
  }, [renderer, onFrame])

  return <div ref={host} className="wallpaper-live-preview">
    {name === "AeroShards" || name === "ShapeWaves"
      ? <CanvasScene name={name} colors={theme.colors} dpr={1} />
      : <EffectScene name={name} dark={theme.dark} colors={theme.colors} thumbnail onError={onError} />}
  </div>
}

// Keep one composited frame in the current palette without retaining a live scene.
function StillScene({ onFrame, onError, ...scene }: Scene & {
  onFrame: FrameReader
  onError: () => void
}) {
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
      still.width = Math.max(1, Math.round(bounds.width * scale))
      still.height = Math.max(1, Math.round(bounds.height * scale))
      const context = still.getContext("2d")
      if (!context) {
        onError()
        return
      }
      context.drawImage(canvas, (rect.left - bounds.left) * scale, (rect.top - bounds.top) * scale, rect.width * scale, rect.height * scale)
      target.replaceChildren(still)
    } else {
      target.replaceChildren(...Array.from(host.children, (child) => child.cloneNode(true)))
    }
    setReady(true)
    onFrame(host)
  }, [onFrame, onError])

  return <>
    <div ref={output} className="wallpaper-live-preview wallpaper-frozen-preview" data-preview-frozen={ready || undefined} />
    {!ready && <LiveScene {...scene} onFrame={capture} onError={onError} />}
  </>
}

export const WallpaperThumbnail = memo(function WallpaperThumbnail({ name, theme, renderer, queue, order, play }: Scene & {
  queue: PreviewQueue
  order: number
  play: boolean
}) {
  const { t } = useI18n()
  const outer = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [completed, setCompleted] = useState<PreviewTheme>()
  const [pending, setPending] = useState<PreviewJob>()
  const [failure, setFailure] = useState<string>()
  const inFlight = useRef<PreviewJob>(undefined)

  useEffect(() => {
    const tile = outer.current
    if (tile) return queue.watch(tile, setVisible)
  }, [queue])

  useEffect(() => {
    if (!visible || completed?.key === theme.key || failure === theme.key) return
    let cancelActive: (() => void) | undefined
    const cancelQueued = queue.schedule(order, (release) => {
      let open = true
      const settle = (result: "ready" | "failed" | "cancelled") => {
        if (!open) return
        open = false
        clearTimeout(timeout)
        if (inFlight.current === job) inFlight.current = undefined
        if (result === "ready") setCompleted(theme)
        if (result === "failed") setFailure(theme.key)
        setPending((previous) => previous === job ? undefined : previous)
        release()
      }
      const job: PreviewJob = { theme, finish: (painted) => settle(painted ? "ready" : "failed") }
      const timeout = window.setTimeout(() => settle("failed"), previewTimeout)
      cancelActive = () => settle("cancelled")
      inFlight.current = job
      setPending(job)
    })
    return () => {
      cancelQueued()
      cancelActive?.()
    }
  }, [visible, completed?.key, theme, failure, order, queue])

  const readFrame = useCallback(() => inFlight.current?.finish(true), [])
  const fail = useCallback(() => inFlight.current?.finish(false), [])
  const requestedTheme = pending?.theme ?? completed
  const status = completed?.key === theme.key ? "ready" : failure === theme.key ? "error" : "loading"
  // Don't compile new programs as the pointer sweeps across the grid. The
  // large preview and at most one hovered/focused tile can keep animating.
  const animate = visible && play && !theme.reduced && status === "ready"
  useEffect(() => {
    if (!animate) {
      setPlaying(false)
      return
    }
    const timer = window.setTimeout(() => setPlaying(true), 140)
    return () => window.clearTimeout(timer)
  }, [animate])

  return <div ref={outer} className="wallpaper-thumbnail" data-preview-status={status} data-preview-rendering={pending ? "" : undefined}
    aria-hidden="true" data-glass-skip="">
    {status === "error" ? <WallpaperStill name={name} dark={theme.dark} /> : requestedTheme && <Suspense fallback={null}>
      <PreviewBoundary key={name} onError={fail}>
        <StillScene key={requestedTheme.key} name={name} theme={requestedTheme} renderer={renderer} onFrame={readFrame} onError={fail} />
        {playing && animate && <LiveScene name={name} theme={theme} renderer={renderer} onError={fail} />}
      </PreviewBoundary>
    </Suspense>}
    {visible && status === "loading" && <div className="wallpaper-wait" data-glass-skip="">
      <LatticeLoader
        status="working"
        label={pending ? t("渲染中", "Rendering") : t("等待渲染", "Queued")}
        errorLabel={t("预览不可用", "Preview unavailable")}
        pattern="orbit" cellSize={4} gap={2} fontSize={10}
        color="var(--primary)" errorColor="var(--destructive)"
        showTimer={false} elapsed={0}
      />
    </div>}
  </div>
})
