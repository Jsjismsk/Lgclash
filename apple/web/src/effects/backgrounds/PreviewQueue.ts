import { isWindowResizing, subscribeWindowSizing } from "../windowSizing"

type StartPreview = (release: () => void) => void

const concurrentPreviews = 2

export class PreviewQueue {
  private jobs = new Map<number, StartPreview>()
  private visibility = new Map<Element, (visible: boolean) => void>()
  private observer?: IntersectionObserver
  private unsubscribe?: () => void
  private frame = 0
  private running = 0

  watch(element: Element, callback: (visible: boolean) => void) {
    this.unsubscribe ??= subscribeWindowSizing(() => this.scheduleFrame())
    this.observer ??= new IntersectionObserver((entries) => {
      for (const entry of entries) {
        this.visibility.get(entry.target)?.(entry.isIntersecting)
      }
    })
    this.visibility.set(element, callback)
    this.observer.observe(element)
    return () => {
      this.observer?.unobserve(element)
      this.visibility.delete(element)
    }
  }

  schedule(order: number, start: StartPreview) {
    this.jobs.set(order, start)
    this.scheduleFrame()
    return () => {
      if (this.jobs.get(order) === start) this.jobs.delete(order)
    }
  }

  private scheduleFrame() {
    if (isWindowResizing() || this.frame || this.running >= concurrentPreviews || !this.jobs.size) return
    this.frame = requestAnimationFrame(this.startNext)
  }

  private startNext = () => {
    this.frame = 0
    if (isWindowResizing() || !this.jobs.size || this.running >= concurrentPreviews) return

    const order = Math.min(...this.jobs.keys())
    const start = this.jobs.get(order)
    this.jobs.delete(order)
    if (!start) return

    this.running += 1
    let released = false
    start(() => {
      if (released) return
      released = true
      this.running -= 1
      this.scheduleFrame()
    })
    this.scheduleFrame()
  }

  destroy() {
    this.unsubscribe?.()
    this.unsubscribe = undefined
    cancelAnimationFrame(this.frame)
    this.frame = 0
    this.jobs.clear()
    this.observer?.disconnect()
    this.visibility.clear()
  }
}
