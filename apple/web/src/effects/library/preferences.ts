import { createContext, createElement, useContext, useMemo, type ReactNode } from "react"

interface VisualEffectsContextValue {
  colors: string[]
  dark: boolean
}

const VisualEffectsContext = createContext<VisualEffectsContextValue>({
  colors: ["#8056c5"],
  dark: false,
})

export function VisualEffectsProvider({ children, colors, dark }: VisualEffectsContextValue & { children: ReactNode }) {
  const value = useMemo(() => ({ colors, dark }), [colors, dark])
  return createElement(VisualEffectsContext.Provider, { value }, children)
}

export function useVisualEffects() {
  return useContext(VisualEffectsContext)
}
