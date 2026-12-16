// WebView2 messages are available only to the packaged, local Windows page.
interface NativePort {
  postMessage(data: unknown): void
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void
}

const port = typeof window !== "undefined" && window.location.origin === "https://lgclash.localhost"
  ? (window as Window & { chrome?: { webview?: NativePort } }).chrome?.webview
  : undefined
const pending = new Map<number, {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: number
}>()
let sequence = 0
let windowed = false

port?.addEventListener("message", ({ data }) => {
  if (data?.event === "frame") {
    windowed = !data.composited && !data.maximized
    window.dispatchEvent(new CustomEvent("lgclash-frame", { detail: Boolean(data.maximized) }))
    return
  }
  if (data?.event === "sizing") {
    window.dispatchEvent(new CustomEvent("lgclash-resizing", { detail: Boolean(data.active) }))
    return
  }
  if (data?.event === "toggle") {
    window.dispatchEvent(new Event("lgclash-toggle"))
    return
  }
  const call = pending.get(data?.id)
  if (!call) return
  window.clearTimeout(call.timer)
  pending.delete(data.id)
  if (data.error) call.reject(new Error(data.error))
  else call.resolve(data.value)
})

const handler = port && {
  postMessage(message: Record<string, unknown>): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const id = ++sequence
      const timer = window.setTimeout(() => {
        pending.delete(id)
        reject(new Error("Windows 服务响应超时。"))
      }, message.action === "downloadUpdate" ? 330000 : 90000)
      pending.set(id, { resolve, reject, timer })
      try {
        port.postMessage({ id, message })
      } catch (error) {
        window.clearTimeout(timer)
        pending.delete(id)
        reject(error)
      }
    })
  },
}

export function windowsHandler() {
  return handler
}

// In fallback mode the browser child covers the parent's resize border.
if (port) window.addEventListener("pointerdown", event => {
  if (!windowed || event.button !== 0) return
  const { clientX: x, clientY: y } = event
  if (Math.min(x, y, innerWidth - x, innerHeight - y) < 6) {
    event.preventDefault()
    void handler?.postMessage({ action: "windowCommand", command: "resize" })
  }
}, true)
