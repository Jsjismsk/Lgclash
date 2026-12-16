import { useSyncExternalStore } from "react"
import { setSceneResizing } from "../../../../src/theme/sceneFrames.ts"

// WebView2 reports the complete Win32 sizing loop. Maximize, snap and DPI
// changes may only generate DOM resize events, so coalesce those too.
const listeners = new Set<() => void>()
let sizing = false
let nativeDrag = false
let timer = 0

function publish(value: boolean) {
  if (sizing === value) return
  sizing = value
  setSceneResizing(value)
  for (const listener of listeners) listener()
}

function finish() {
  window.clearTimeout(timer)
  timer = 0
  nativeDrag = false
  publish(false)
}

function resize() {
  window.clearTimeout(timer)
  // Recover from a lost WM_EXITSIZEMOVE without breaking a normal drag.
  timer = window.setTimeout(finish, nativeDrag ? 2000 : 140)
  publish(true)
}

function nativeResize(event: Event) {
  nativeDrag = (event as CustomEvent<boolean>).detail === true
  if (nativeDrag) resize()
  else finish()
}

export function subscribeWindowSizing(listener: () => void) {
  if (!listeners.size) {
    window.addEventListener("lgclash-resizing", nativeResize)
    window.addEventListener("resize", resize)
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size) return
    window.removeEventListener("lgclash-resizing", nativeResize)
    window.removeEventListener("resize", resize)
    finish()
  }
}

export const isWindowResizing = () => sizing

export function useWindowResizing() {
  return useSyncExternalStore(subscribeWindowSizing, isWindowResizing)
}
