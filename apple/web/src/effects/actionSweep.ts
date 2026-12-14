import { flushSync } from "react-dom"
import { sweepFrom, sweepPage } from "@/components/liquid-glass/glass-sweep"

const blues = ["#0b3fb8", "#0a6cff", "#5aa9ff", "#d6e9ff"]

// Keep the original hit point even if the pending label changes the button's size.
// Only the successful state change belongs inside the view transition.
export async function sweepAction<T>(button: Element | null, work: Promise<T>, commit: (value: T) => void) {
  const origin = button && sweepFrom(button, "center")
  const value = await work
  if (!origin || !button.isConnected || !button.getClientRects().length) {
    commit(value)
    return
  }
  await new Promise<void>((resolve, reject) => {
    const change = () => {
      try {
        flushSync(() => commit(value))
        resolve()
      } catch (error) {
        reject(error)
      }
    }
    if (!sweepPage({ ...origin, colors: blues, work, change })) change()
  })
}
