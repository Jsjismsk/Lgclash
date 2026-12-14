import type { ReactNode } from "react"
import { DashboardEffect } from "@/effects/library/dashboard"
import { useVisualEffects } from "@/effects/library/preferences"

type ViewArea = "profiles" | "proxies" | "connections" | "rules" | "logs" | "settings"

export function ViewEffect({ area, children }: { area: ViewArea; children: ReactNode }) {
  const { visualEffects, colors, dark } = useVisualEffects()
  return (
    <DashboardEffect effect={visualEffects[area]} color={colors[0]} dark={dark}>
      {children}
    </DashboardEffect>
  )
}
