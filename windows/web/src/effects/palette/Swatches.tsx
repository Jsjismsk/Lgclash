import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react"
import { useI18n } from "@/i18n"
import { swatchOffsets } from "./reorder"

type Gesture = { id: number; from: number; x: number; step: number; button: HTMLButtonElement }

export function Swatches({ colors, active, disabled, select, move }: {
  colors: string[]
  active: number
  disabled: boolean
  select: (slot: number) => void
  move: (from: number, to: number) => void
}) {
  const { t } = useI18n()
  const pointer = useRef<Gesture | null>(null)
  const dragged = useRef(false)
  const focusAfterMove = useRef<HTMLButtonElement | null>(null)
  const [preview, setPreview] = useState<ReturnType<typeof swatchOffsets>>()

  useLayoutEffect(() => {
    if (disabled || !focusAfterMove.current) return
    if (document.activeElement === document.body) focusAfterMove.current.focus({ preventScroll: true })
    focusAfterMove.current = null
  })

  const cancel = useCallback(() => {
    const p = pointer.current
    if (!p) return
    pointer.current = null
    if (p.button.hasPointerCapture(p.id)) p.button.releasePointerCapture(p.id)
    setPreview(undefined)
  }, [])

  useEffect(() => {
    const escape = (event: globalThis.KeyboardEvent) => { if (event.key === "Escape") cancel() }
    window.addEventListener("keydown", escape)
    window.addEventListener("blur", cancel)
    window.addEventListener("resize", cancel)
    return () => {
      window.removeEventListener("keydown", escape)
      window.removeEventListener("blur", cancel)
      window.removeEventListener("resize", cancel)
      cancel()
    }
  }, [cancel, colors, disabled])

  function begin(event: PointerEvent<HTMLButtonElement>, from: number) {
    if (disabled || !event.isPrimary || event.button !== 0 || pointer.current) return
    dragged.current = false
    if (colors.length < 2) return
    const button = event.currentTarget
    const group = button.parentElement!
    const first = group.firstElementChild!.getBoundingClientRect()
    const last = group.lastElementChild!.getBoundingClientRect()
    const step = (last.left - first.left) / (colors.length - 1)
    if (step <= 0) return
    button.setPointerCapture(event.pointerId)
    pointer.current = { id: event.pointerId, from, x: event.clientX, step, button }
  }

  function track(event: PointerEvent<HTMLButtonElement>, drop = false) {
    const p = pointer.current
    if (!p || p.id !== event.pointerId) return
    const dx = event.clientX - p.x
    if (Math.abs(dx) >= 4) dragged.current = true
    if (drop) cancel()
    if (!dragged.current) return
    const next = swatchOffsets(colors.length, p.from, p.step, dx)
    if (drop) move(p.from, next.to)
    else setPreview(next)
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, from: number) {
    const last = colors.length - 1
    const to = event.key === "ArrowLeft" ? Math.max(0, from - 1) : event.key === "ArrowRight" ? Math.min(last, from + 1)
      : event.key === "Home" ? 0 : event.key === "End" ? last : null
    if (to === null || pointer.current) return
    event.preventDefault()
    const target = event.currentTarget.parentElement!.querySelectorAll("button")[to]
    if (event.altKey && from !== to) {
      focusAfterMove.current = target
      move(from, to)
    } else select(to)
    target.focus({ preventScroll: true })
  }

  return (
    <div className="palette-swatches" role="group" aria-label={t("调色板", "Palette")}>
      {colors.map((swatch, position) => (
        <button type="button" className="palette-swatch" key={position} disabled={disabled} data-swatch-index={position}
          data-moving={preview?.from === position || undefined} title={swatch.toUpperCase()}
          aria-pressed={active === position}
          aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Alt+Home Alt+End"
          aria-label={position === 0 ? t(`主色 ${swatch}`, `Primary color ${swatch}`) : t(`第 ${position + 1} 种颜色 ${swatch}`, `Color ${position + 1} ${swatch}`)}
          style={{ "--swatch": swatch, "--swatch-shift": preview && `${preview.offsets[position]}px` } as React.CSSProperties}
          onPointerDown={(event) => begin(event, position)}
          onPointerMove={(event) => track(event)}
          onPointerUp={(event) => track(event, true)}
          onPointerCancel={(event) => { if (pointer.current?.id === event.pointerId) cancel() }}
          onLostPointerCapture={(event) => { if (pointer.current?.id === event.pointerId) cancel() }}
          onContextMenu={(event) => event.preventDefault()}
          onClick={(event) => { if (event.detail === 0 || !dragged.current) select(position) }}
          onKeyDown={(event) => navigate(event, position)} />
      ))}
    </div>
  )
}
