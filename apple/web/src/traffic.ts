import type { ConnectionSnapshot } from "./runtime"

export interface Sample {
  time: number
  down: number
  up: number
  downloaded: number
  uploaded: number
}

export const emptySample: Sample = { time: 0, down: 0, up: 0, downloaded: 0, uploaded: 0 }
export const sampleCount = 36

export function appendTrafficSample(
  items: Sample[],
  { downloadTotal: downloaded, uploadTotal: uploaded }: ConnectionSnapshot,
  time: number,
): Sample[] {
  const previous = items.at(-1)
  const seconds = previous ? (time - previous.time) / 1000 : 0
  // A manual refresh of the connections list may arrive just after a poll.
  if (previous && seconds < 0.25) return items
  const sample = {
    time, downloaded, uploaded,
    down: previous ? Math.max(0, (downloaded - previous.downloaded) / seconds) : 0,
    up: previous ? Math.max(0, (uploaded - previous.uploaded) / seconds) : 0,
  }
  return [...items.slice(-(sampleCount - 1)), sample]
}
