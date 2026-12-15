export type GraphicsAcceleration = "auto" | "on" | "off"
export type WebGLSupport = "checking" | "available" | "limited" | "unavailable"
export type RenderingMode = "balanced" | "full" | "static"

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

// Limit only the wallpaper's drawing buffer, never the text or traffic chart.
export function wallpaperRatio(width: number, height: number) {
  return Math.min(1.25, Math.sqrt(1_250_000 / Math.max(1, width * height)))
}

// Avoid probing separately for the orb, active wallpaper and preview queue.
let cachedSupport: WebGLSupport | undefined
export function graphicsSupport() {
  return cachedSupport ??= probeWebGL()
}
