export type GraphicsAcceleration = "auto" | "on" | "off"
export type WebGLSupport = "checking" | "available" | "limited" | "unavailable"
export type RenderingMode = "balanced" | "full" | "static"
export let graphicsRenderer = ""

export function normalizeGraphicsAcceleration(value: unknown): GraphicsAcceleration {
  return value === "on" || value === "off" ? value : "auto"
}

// A context alone doesn't prove that a WebView can render into its drawing buffer.
// Test a single pixel once, independently of the page's real canvases. The system
// chooses the physical GPU, so never advertise a specific GPU or Metal device.
export function probeWebGL(): WebGLSupport {
  for (const strict of [true, false]) {
    let gl: WebGL2RenderingContext | null = null
    try {
      const canvas = document.createElement("canvas")
      canvas.width = canvas.height = 1
      gl = canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: strict, antialias: false, depth: false })
      if (!gl) continue
      const pixel = new Uint8Array(4)
      gl.clearColor(1, 0, 1, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      if (!gl.isContextLost() && pixel[0] === 255 && pixel[1] === 0 && pixel[2] === 255 && pixel[3] === 255) {
        // Reuse the startup probe. Opening Settings must not allocate and
        // synchronously warm up another graphics context.
        try {
          const info = gl.getExtension("WEBGL_debug_renderer_info")
          if (info) graphicsRenderer = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
        } catch { /* A WebView can hide device information independently of rendering. */ }
        return strict ? "available" : "limited"
      }
    } catch {
      // An unavailable graphics process shouldn't prevent the app from starting.
    } finally {
      gl?.getExtension("WEBGL_lose_context")?.loseContext()
    }
  }
  return "unavailable"
}

export function renderingMode(setting: GraphicsAcceleration, support: WebGLSupport): RenderingMode {
  if (setting === "off" || support === "checking" || support === "unavailable") return "static"
  if (setting === "on") return "full"
  return support === "limited" ? "static" : "balanced"
}

// Avoid probing separately for the orb, active wallpaper and preview queue.
let cachedSupport: WebGLSupport | undefined
export function graphicsSupport() {
  return cachedSupport ??= probeWebGL()
}

// Pixel cost varies by background. The volumetric glyphs and ray-marched
// scenes have several passes per pixel. Soft gradients can be upscaled.
const heavy = new Set(["NeonGlyphs", "Ferrofluid", "LiquidEther", "LightPillar",
  "Orb", "Prism", "LightTunnel", "GhostFibers", "PlasmaWave", "Hyperspeed", "Balatro"])

export function sceneRatio(width: number, height: number, full: boolean, name: string, pressure: number) {
  const soft = name === "SoftAurora" || name === "Aurora" || name === "Silk"
  const fine = name === "DotGrid" || name === "ShapeGrid" || name === "MagnetLines"
  const pixels = soft ? (full ? 210_000 : 150_000)
    : heavy.has(name) ? (full ? 330_000 : 230_000)
    : fine ? (full ? 1_500_000 : 900_000) : (full ? 650_000 : 440_000)
  const ceiling = soft ? 0.75 : full ? 1.5 : 1.15
  const ratio = Math.min(ceiling, Math.sqrt(pixels / Math.max(1, width * height)), 4096 / Math.max(1, width, height))
  return ratio * (pressure === 0 ? 1 : pressure === 1 ? 0.82 : 0.67)
}

// Estimate presentation pressure without a synchronous GPU readback. Two
// slow windows are required to reduce detail, six smooth ones to restore it.
export class FrameBudget {
  private last = 0
  private elapsed = 0
  private late = 0
  private streak = 0
  level = 0

  resetSample() {
    this.last = this.elapsed = this.late = this.streak = 0
  }

  sample(now: number) {
    const delta = now - this.last
    if (!this.last || delta > 750) {
      this.resetSample()
      this.last = now
      return false
    }
    this.last = now
    this.elapsed += delta
    if (delta >= 24) this.late += delta
    if (this.elapsed < 1000) return false

    const load = this.late / this.elapsed
    this.elapsed = this.late = 0
    if (load > 0.25) this.streak = Math.max(this.streak, 0) + 1
    else if (load < 0.04) this.streak = Math.min(this.streak, 0) - 1
    else this.streak = 0

    if (this.streak >= 2 && this.level < 2) ++this.level
    else if (this.streak <= -6 && this.level > 0) --this.level
    else return false
    this.streak = 0
    return true
  }
}
