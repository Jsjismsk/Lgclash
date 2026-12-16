import { flushSync } from "react-dom"
import { drawDom } from "@/components/liquid-glass/dom-snapshot"
import { defaultStyle, duration, hexToRgb, lightStyle, newFront, rimLumps, waveFront } from "@/components/liquid-glass/glass-wave-model"
import { WaveRenderer } from "@/components/liquid-glass/glass-wave-renderer"

const blues = ["#0b3fb8", "#0a6cff", "#5aa9ff", "#d6e9ff"].map(hexToRgb)
const style = {
  ...defaultStyle("center"),
  palette: { colors: blues, behind: blues[0], ahead: blues[3] },
  cornerRadius: 0, anticipation: .16, travel: 1.78, particleLife: 0,
  linger: -.1, rimFade: 1.2, hairlineLinger: .12, hairlineFade: 1.2,
}
const reduced = matchMedia("(prefers-reduced-motion: reduce)")
let wave: { canvas: HTMLCanvasElement; renderer: WaveRenderer } | undefined
let stop: (() => void) | undefined
let enabled = false

function prepare() {
  if (wave && !wave.renderer.lost) return wave
  try {
    const canvas = document.createElement("canvas")
    const renderer = new WaveRenderer(canvas, { alpha: true })
    if (!renderer.ok) return
    canvas.setAttribute("aria-hidden", "true")
    canvas.dataset.glassSkip = ""
    canvas.dataset.sweepBand = ""
    canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:2147483000;pointer-events:none"
    wave = { canvas, renderer }
    return wave
  } catch {
    // A missing WebGL context must never change the outcome of an action.
    return
  }
}

// Compile once while idle. WebKit compiles the wave programs synchronously.
export function warmActionSweep() {
  enabled = true
  const warm = () => { if (!document.hidden && !reduced.matches) prepare() }
  const idle = typeof requestIdleCallback === "function"
  const task = idle ? requestIdleCallback(warm) : window.setTimeout(warm, 1200)
  return () => {
    enabled = false
    if (idle) cancelIdleCallback(task)
    else window.clearTimeout(task)
    stop?.()
    wave?.renderer.dispose()
    wave = undefined
  }
}

// Keep the actual page interactive and at native resolution. Only the strip
// being refracted needs a texture. Capture it once and cap GPU work on Retina.
function play(box: DOMRect) {
  const ready = prepare()
  if (!ready) return
  const { canvas, renderer } = ready
  const root = document.documentElement
  const w = innerWidth, h = innerHeight
  const scale = Math.min(1, Math.sqrt(1_100_000 / (w * h)))
  const snapshot = document.createElement("canvas")
  snapshot.width = canvas.width = Math.round(w * scale)
  snapshot.height = canvas.height = Math.round(h * scale)
  const ctx = snapshot.getContext("2d")
  if (!ctx) return
  const light = !root.classList.contains("dark")
  const look = light ? lightStyle(style) : style
  const time = 1000 * duration(look)
  const front = newFront()
  const unit = Math.max(1, Math.min(2, Math.min(w, h) / 540))
  const width = w / unit, height = h / unit
  const from = { x: box.left / unit, y: box.top / unit, w: box.width / unit, h: box.height / unit }
  const events = new AbortController()
  let frame = 0
  let start = 0
  let stage: "capture" | "upload" | "wave" = "capture"

  function finish() {
    cancelAnimationFrame(frame)
    events.abort()
    canvas.remove()
    root.removeAttribute("data-sweep")
    delete root.dataset.sweepCapture
    stop = undefined
    renderer.clearScreen("content")
  }

  // Separate React's commit, the DOM snapshot and texture upload so none
  // of them has to share the first moving frame.
  const tick = (now: number) => {
    if (renderer.lost) return finish()
    try {
      if (stage === "capture") {
        root.dataset.sweepCapture = ""
        ctx.scale(scale, scale)
        drawDom(ctx, document.body, {
          origin: { left: 0, top: 0 }, region: { left: 0, top: 0, right: w, bottom: h },
          skip: (element) => element.hasAttribute("data-glass-skip"),
        })
        delete root.dataset.sweepCapture
        stage = "upload"
      } else if (stage === "upload") {
        renderer.setScreen(snapshot, width, height, look.blur)
        stage = "wave"
      } else {
        if (!start) start = now
        const progress = (now - start) / time
        if (progress >= 1) return finish()
        waveFront(progress, from, width, height, look, null, front)
        // The round lens normally protects only the height of its source.
        // Keep the wider button and its changing label live inside the ring.
        front.hold = Math.max(front.hold, from.w * .8)
        renderer.render(front, look, rimLumps(front.time, width, height, 0, look.rimPulse), null, { same: true, light, round: true })
      }
      frame = requestAnimationFrame(tick)
    } catch {
      finish()
    }
  }

  stop = finish
  for (const type of ["pointerdown", "wheel", "keydown", "hashchange", "visibilitychange"]) {
    window.addEventListener(type, finish, { capture: true, passive: true, signal: events.signal })
  }
  // Media in newly imported profile cards also fires non-viewport resize events.
  window.addEventListener("resize", () => {
    if (innerWidth !== w || innerHeight !== h) finish()
  }, { signal: events.signal })
  reduced.addEventListener("change", finish, { signal: events.signal })
  root.dataset.sweep = ""
  document.body.appendChild(canvas)
  frame = requestAnimationFrame(tick)
}

export async function sweepAction<T>(button: Element | null, work: Promise<T>, commit: (value: T) => void) {
  stop?.()
  // Read the hit point before a pending label changes the button's size.
  const box = button?.getBoundingClientRect()
  const value = await work
  const visible = button?.isConnected && button.getClientRects().length
  if (!enabled || !box || !visible || document.hidden || reduced.matches) {
    commit(value)
    return
  }
  flushSync(() => commit(value))
  play(box)
}
