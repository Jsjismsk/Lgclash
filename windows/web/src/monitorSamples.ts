import type { MotionBudget } from "../../../src/theme/sceneFrames.ts"

export function motionBudget(value: unknown): MotionBudget {
  return value === "eco" || value === "smooth" ? value : "auto"
}

export function summarizeFrames(deltas: number[], seconds: number, paints: number) {
  if (!deltas.length || seconds <= 0) return
  const ordered = [...deltas].sort((a, b) => a - b)
  return {
    callbacks: Math.round(deltas.length / seconds),
    interval: ordered[Math.ceil(ordered.length * .95) - 1],
    effects: Math.max(0, Math.round(paints / seconds)),
  }
}

export function rendererName(value: string) {
  return value.replace(/^ANGLE \([^,]+, /, "").replace(/ \(0x[\da-f]+\).*$/i, "")
}
