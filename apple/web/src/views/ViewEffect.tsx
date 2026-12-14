import type { ReactNode } from "react"
import { DashboardEffect, type DashboardEffectId } from "@/effects/library/dashboard"
import { useVisualEffects } from "@/effects/library/preferences"

export function ViewEffect({ effect, children, className }: {
  effect: DashboardEffectId
  children: ReactNode
  className?: string
}) {
  const { colors, dark } = useVisualEffects()
  return (
    <DashboardEffect effect={effect} color={colors[0]} dark={dark} className={className}>
      {children}
    </DashboardEffect>
  )
}
