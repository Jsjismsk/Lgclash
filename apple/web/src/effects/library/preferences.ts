import { createContext, createElement, useContext, useMemo, type ReactNode } from "react"
import { normalizeDashboardEffect, type DashboardEffectId } from "./dashboard"
import { normalizeMicroEffect, normalizeTextEffect, type MicroEffectId, type TextEffectId } from "./text-micro"

export interface VisualEffects {
  heading: TextEffectId
  navigationText: TextEffectId
  connectionText: TextEffectId
  metricText: TextEffectId
  profileText: TextEffectId
  panels: DashboardEffectId
  primaryAction: DashboardEffectId
  profiles: DashboardEffectId
  proxies: DashboardEffectId
  connections: DashboardEffectId
  rules: DashboardEffectId
  logs: DashboardEffectId
  settings: DashboardEffectId
  palette: DashboardEffectId
  feedback: MicroEffectId
  toast: MicroEffectId
}

export const defaultVisualEffects: VisualEffects = {
  heading: "none",
  navigationText: "none",
  connectionText: "none",
  metricText: "none",
  profileText: "none",
  panels: "none",
  primaryAction: "none",
  profiles: "none",
  proxies: "none",
  connections: "none",
  rules: "none",
  logs: "none",
  settings: "none",
  palette: "none",
  feedback: "none",
  toast: "none",
}

export function normalizeVisualEffects(value: unknown): VisualEffects {
  if (!value || typeof value !== "object") return defaultVisualEffects
  const stored = value as Partial<Record<keyof VisualEffects, unknown>>
  return {
    heading: normalizeTextEffect(stored.heading),
    navigationText: normalizeTextEffect(stored.navigationText),
    connectionText: normalizeTextEffect(stored.connectionText),
    metricText: normalizeTextEffect(stored.metricText),
    profileText: normalizeTextEffect(stored.profileText),
    panels: normalizeDashboardEffect(stored.panels),
    primaryAction: normalizeDashboardEffect(stored.primaryAction),
    profiles: normalizeDashboardEffect(stored.profiles),
    proxies: normalizeDashboardEffect(stored.proxies),
    connections: normalizeDashboardEffect(stored.connections),
    rules: normalizeDashboardEffect(stored.rules),
    logs: normalizeDashboardEffect(stored.logs),
    settings: normalizeDashboardEffect(stored.settings),
    palette: normalizeDashboardEffect(stored.palette),
    feedback: normalizeMicroEffect(stored.feedback),
    toast: normalizeMicroEffect(stored.toast),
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
