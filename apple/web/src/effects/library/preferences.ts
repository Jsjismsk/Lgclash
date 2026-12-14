import { createContext, createElement, useContext, useMemo, type ReactNode } from "react"
import type { DashboardEffectId } from "./dashboard"

export const panelEdgeEffects = ["star-border", "border-glow", "electric-border", "none"] as const satisfies readonly DashboardEffectId[]
export const connectFeedbackEffects = ["magnet", "glare-hover", "click-spark", "none"] as const satisfies readonly DashboardEffectId[]

export interface VisualEffects {
  panelEdge: (typeof panelEdgeEffects)[number]
  connectFeedback: (typeof connectFeedbackEffects)[number]
}

export const defaultVisualEffects: VisualEffects = {
  panelEdge: "star-border",
  connectFeedback: "magnet",
}

function readChoice<T extends string>(choices: readonly T[], value: unknown, legacy: unknown, fallback: T): T {
  return choices.find((choice) => choice === value)
    ?? choices.find((choice) => choice !== "none" && choice === legacy)
    ?? fallback
}

export function normalizeVisualEffects(value: unknown): VisualEffects {
  if (!value || typeof value !== "object") return defaultVisualEffects
  const stored = value as { panelEdge?: unknown; connectFeedback?: unknown; panels?: unknown; primaryAction?: unknown }
  return {
    panelEdge: readChoice(panelEdgeEffects, stored.panelEdge, stored.panels, defaultVisualEffects.panelEdge),
    connectFeedback: readChoice(connectFeedbackEffects, stored.connectFeedback, stored.primaryAction, defaultVisualEffects.connectFeedback),
  }
}

interface VisualEffectsContextValue {
  visualEffects: VisualEffects
  colors: string[]
  dark: boolean
}

const VisualEffectsContext = createContext<VisualEffectsContextValue>({
  visualEffects: defaultVisualEffects,
  colors: ["#8056c5"],
  dark: false,
})

export function VisualEffectsProvider({ children, visualEffects, colors, dark }: VisualEffectsContextValue & { children: ReactNode }) {
  const value = useMemo(() => ({ visualEffects, colors, dark }), [visualEffects, colors, dark])
  return createElement(VisualEffectsContext.Provider, { value }, children)
}

export function useVisualEffects() {
  return useContext(VisualEffectsContext)
}
