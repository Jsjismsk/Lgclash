import { useFrameBudget } from "../../../../../src/experience/useFrameBudget"
import { createContext, createElement, useContext, useEffect, useMemo, useState, type ReactNode } from "react"
import { probeWebGL, renderingMode, type GraphicsAcceleration, type RenderingMode, type WebGLSupport } from "../graphics"

interface VisualEffectsContextValue {
  colors: string[]
  dark: boolean
  graphics: RenderingMode
  support: WebGLSupport
  liveGlass: boolean
}

const VisualEffectsContext = createContext<VisualEffectsContextValue>({
  colors: ["#8056c5"],
  dark: false,
  graphics: "static",
  support: "checking",
  liveGlass: false,
})

export function useGraphics(setting: GraphicsAcceleration, ready: boolean) {
  const [support, setSupport] = useState<WebGLSupport>("checking")
  const check = ready && setting !== "off"
  useEffect(() => {
    if (!check) {
      setSupport("checking")
      return
    }
    const frame = requestAnimationFrame(() => setSupport(probeWebGL()))
    return () => cancelAnimationFrame(frame)
  }, [check])
  const band=useFrameBudget(check&&support==="available"&&setting==="auto")
  return { support, graphics: band==="still" ? "static" as const : renderingMode(setting, support) }
}

export function VisualEffectsProvider({ children, colors, dark, graphics, support, liveGlass }: VisualEffectsContextValue & { children: ReactNode }) {
  const value = useMemo(() => ({ colors, dark, graphics, support, liveGlass }), [colors, dark, graphics, support, liveGlass])
  return createElement(VisualEffectsContext.Provider, { value }, children)
}

export function useVisualEffects() {
  return useContext(VisualEffectsContext)
}
