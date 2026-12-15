export function reorder(colors: string[], from: number, to: number) {
  if (from === to || Math.min(from, to) < 0 || Math.max(from, to) >= colors.length) return colors
  const ordered = [...colors]
  ordered.splice(to, 0, ...ordered.splice(from, 1))
  return ordered
}

// Use the original slot spacing (including the gap), never the moving buttons'
// hit boxes. The pointer can cross any number of slots in a single frame.
export function swatchOffsets(count: number, from: number, step: number, dx: number) {
  const offset = Math.max(-from * step, Math.min(dx, (count - 1 - from) * step))
  const to = Math.round(from + offset / step)
  const offsets = Array.from({ length: count }, (_, i) => {
    if (i === from) return offset
    if (from < i && i <= to) return -step
    if (from > i && i >= to) return step
    return 0
  })
  return { from, to, offsets }
}
