import { useLayoutEffect, useRef, type ReactNode } from "react"
import { isWindowResizing, subscribeWindowSizing } from "./windowSizing"

// The scene's own ResizeObserver allocates its WebGL drawing buffer and
// framebuffer attachments. During dragging only stretch the compositor layer.
// Keep the scene mounted, including its shaders, animation clock and pointer input.
export function SceneSurface({ children }: { children: ReactNode }) {
  const viewport = useRef<HTMLDivElement>(null)
  const scene = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const host = viewport.current!
    const style = scene.current!.style
    let width = 0
    let height = 0
    function fit(w: number, h: number) {
      if (w <= 0 || h <= 0) return
      if (width && height && isWindowResizing()) {
        style.transform = `scale(${w / width},${h / height})`
        return
      }
      width = w
      height = h
      style.width = `${width}px`
      style.height = `${height}px`
      style.transform = ""
    }
    const settle = () => {
      if (!isWindowResizing()) fit(host.clientWidth, host.clientHeight)
    }
    const unsubscribe = subscribeWindowSizing(settle)
    const observer = new ResizeObserver(([{ contentRect }]) => fit(contentRect.width, contentRect.height))
    observer.observe(host)
    settle()
    return () => {
      observer.disconnect()
      unsubscribe()
    }
  }, [])
  return (
    <div ref={viewport} style={{ position: "absolute", inset: 0, overflow: "hidden" }}>
      <div ref={scene} style={{ position: "absolute", inset: 0, transformOrigin: "top left" }}>
        {children}
      </div>
    </div>
  )
}
