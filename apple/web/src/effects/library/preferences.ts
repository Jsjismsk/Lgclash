import { createContext, createElement, useContext, useEffect, useMemo, useState, type ReactNode } from "react"
import { graphicsSupport, renderingMode, type GraphicsAcceleration, type RenderingMode, type WebGLSupport } from "../graphics"

interface VisualEffectsContextValue {
  colors: string[]
  dark: boolean
  graphics: RenderingMode
  support: WebGLSupport
}

const VisualEffectsContext = createContext<VisualEffectsContextValue>({
  colors: ["#8056c5"],
  dark: false,
  graphics: "static",
  support: "checking",
})

export function useGraphics(setting: GraphicsAcceleration, ready: boolean) {
  const [support, setSupport] = useState<WebGLSupport>("checking")
  const check = ready && setting !== "off"
  useEffect(() => {
    if (!check) {
      setSupport("checking")
      return
    }
    const frame = requestAnimationFrame(() => setSupport(graphicsSupport()))
    return () => cancelAnimationFrame(frame)
  }, [check])
  return { support, graphics: renderingMode(setting, support) }
}

export function VisualEffectsProvider({ children, colors, dark, graphics, support }: VisualEffectsContextValue & { children: ReactNode }) {
  const value = useMemo(() => ({ colors, dark, graphics, support }), [colors, dark, graphics, support])
  return createElement(VisualEffectsContext.Provider, { value }, children)
}

export function useVisualEffects() {
  return useContext(VisualEffectsContext)
}
