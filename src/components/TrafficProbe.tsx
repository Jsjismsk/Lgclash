import { useState } from "react"
import "./TrafficProbe.css"

type Point = { time: number; down: number; up: number }

// Coordinates match the rolling chart. Index from the newest sample so the
// crosshair stays under the pointer as new samples arrive or the window fills.
export function TrafficProbe({ samples, count, ceiling, label, secondsAgo, rate }: {
  samples: Point[]
  count: number
  ceiling: number
  label: string
  secondsAgo: (n: number) => string
  rate: (value: number) => string
}) {
  const [offset, setOffset] = useState<number>()
  const last = samples.length - 1
  if (last < 1) return null
  const index = Math.max(0, last - (offset ?? 0))
  const current = samples[index]
  const ago = secondsAgo(Math.round((samples[last].time - current.time) / 1000))
  const down = "↓ " + rate(current.down)
  const up = "↑ " + rate(current.up)
  const x = 100 * (1 - (last - index) / (count - 1))
  const height = (value: number) => (96 - (80 * value / ceiling)) + "%"

  return (
    <div className="traffic-probe" role="slider" tabIndex={0} aria-label={label}
      aria-valuemin={1} aria-valuemax={samples.length} aria-valuenow={index + 1}
      aria-valuetext={ago + ", " + down + ", " + up}
      onPointerMove={event => {
        const { right, width } = event.currentTarget.getBoundingClientRect()
        if (!width) return
        setOffset(Math.max(0, Math.min(last, Math.round((right - event.clientX) / width * (count - 1)))))
      }}
      onPointerLeave={() => setOffset(undefined)}
      onFocus={() => setOffset(value => value ?? 0)}
      onBlur={() => setOffset(undefined)}
      onKeyDown={event => {
        switch (event.key) {
          case "ArrowLeft": case "ArrowDown": setOffset(Math.min(last, last - index + 1)); break
          case "ArrowRight": case "ArrowUp": setOffset(Math.max(0, last - index - 1)); break
          case "Home": setOffset(last); break
          case "End": setOffset(0); break
          case "Escape": setOffset(undefined); break
          default: return
        }
        event.preventDefault()
      }}>
      {offset !== undefined && <>
        <span className="probe-mark" style={{ left: x + "%" }}>
          <i style={{ top: height(current.down), backgroundColor: "var(--download)" }} />
          <i style={{ top: height(current.up), backgroundColor: "var(--upload)" }} />
        </span>
        <span className="probe-readout" data-side={x > 50 ? "start" : "end"}>
          <small>{ago}</small><b>{down}</b><b>{up}</b>
        </span>
      </>}
    </div>
  )
}
