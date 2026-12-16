export * from "../../../../src/theme/graphics.ts"

// Only the wallpaper is downsampled. Soft Aurora's wide, soft gradients
// need far fewer pixels than text, thin lines or a procedural dot grid.
export function sceneRatio(width: number, height: number, cinematic: boolean, aurora: boolean, pressure: number) {
  const pixels = aurora ? (cinematic ? 1_050_000 : 400_000) : (cinematic ? 2_000_000 : 900_000)
  const ceiling = aurora ? (cinematic ? 1.25 : 0.8) : (cinematic ? 2 : 1.25)
  const ratio = Math.min(ceiling, Math.sqrt(pixels / Math.max(1, width * height)), 4096 / Math.max(1, width, height))
  return ratio * (pressure === 0 ? 1 : pressure === 1 ? 0.8 : 0.64)
}

// Estimate presentation pressure without a synchronous GPU readback. Two
// slow windows are required to reduce detail, six smooth ones to restore it.
export class FrameBudget {
  private last = 0
  private elapsed = 0
  private late = 0
  private streak = 0
  level = 0

  resetSample() {
    this.last = this.elapsed = this.late = this.streak = 0
  }

  sample(now: number) {
    const delta = now - this.last
    if (!this.last || delta > 250) {
      this.resetSample()
      this.last = now
      return false
    }
    this.last = now
    this.elapsed += delta
    if (delta >= 24) this.late += delta
    if (this.elapsed < 1000) return false

    const load = this.late / this.elapsed
    this.elapsed = this.late = 0
    if (load > 0.25) this.streak = Math.max(this.streak, 0) + 1
    else if (load < 0.04) this.streak = Math.min(this.streak, 0) - 1
    else this.streak = 0

    if (this.streak >= 2 && this.level < 2) ++this.level
    else if (this.streak <= -6 && this.level > 0) --this.level
    else return false
    this.streak = 0
    return true
  }
}
