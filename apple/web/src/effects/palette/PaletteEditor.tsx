import { ArrowLeft, ArrowRight, Minus, Paintbrush, Plus, RotateCcw } from "lucide-react"
import { useRef, useState, type PointerEvent } from "react"
import { ColorPicker, ColorPickerArea, ColorPickerAreaThumb, ColorPickerSlider, ColorPickerSliderThumb } from "@ui-sdk/react/color-picker"
import { GlassButton } from "@/components/liquid-glass/glass-button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useReducedMotion } from "@/effects/backgrounds/scene"
import { DashboardEffect } from "@/effects/library/dashboard"
import ClickSpark from "@/effects/library/dashboard/upstream/ClickSpark"
import { AnimatedTitle } from "@/effects/library/text-micro"
import { useI18n } from "@/i18n"
import { ViewGlassField } from "@/views/common"
import { defaultColors, isHex, maxColors } from "./theme"
import "./palette.css"

function ColorEditor({ color, disabled, label, onApply }: {
  color: string; disabled: boolean; label: string; onApply: (value: string) => void
}) {
  const { t } = useI18n()
  const [draft, setDraft] = useState(color)
  const [sample, setSample] = useState(color)
  const valid = isHex(draft)

  function change(value: string) {
    const hex = value.startsWith("#") ? value : `#${value}`
    setDraft(hex)
    if (isHex(hex)) setSample(hex.toLowerCase())
  }

  return (
    <div className="palette-controls">
      <ColorPicker aria-label={label} space="hsv" format="hex" value={sample} disabled={disabled} onValueChange={change} className="palette-picker">
        <ColorPickerArea className="palette-plane">
          <ColorPickerAreaThumb className="palette-thumb" aria-label={t("饱和度和明度", "Saturation and brightness")} />
        </ColorPickerArea>
        <ColorPickerSlider className="palette-hue" channel="hue">
          <ColorPickerSliderThumb className="palette-thumb" aria-label={t("色相", "Hue")} />
        </ColorPickerSlider>
      </ColorPicker>
      <Field data-invalid={!valid} className="palette-hex">
        <FieldLabel htmlFor="palette-hex">{label}</FieldLabel>
        <ViewGlassField>
          <Input id="palette-hex" value={draft} maxLength={7} disabled={disabled} autoCapitalize="characters"
            spellCheck={false} aria-invalid={!valid} onChange={(event) => change(event.currentTarget.value)}
            onKeyDown={(event) => { if (event.key === "Enter" && valid && !disabled) onApply(draft.toLowerCase()) }} />
        </ViewGlassField>
        {!valid && <FieldError>{t("输入六位十六进制色值。", "Enter a six-digit hex color.")}</FieldError>}
        <DashboardEffect effect="glare-hover" color={sample} className="palette-apply-effect">
          <GlassButton material="tinted" className="bg-glass-primary text-glass-primary-foreground"
            disabled={disabled || !valid || color === draft.toLowerCase()}
            onClick={() => onApply(draft.toLowerCase())}>{t("应用颜色", "Apply color")}</GlassButton>
        </DashboardEffect>
      </Field>
    </div>
  )
}

export function PaletteEditor({ colors, disabled, onChange }: {
  colors: string[]; disabled: boolean; onChange: (colors: string[]) => void
}) {
  const { t } = useI18n()
  const reduced = useReducedMotion()
  const [index, setIndex] = useState(0)
  const active = Math.min(index, colors.length - 1)
  const color = colors[active]
  const dragStart = useRef<{ index: number; x: number; id: number } | undefined>(undefined)
  const [dragTarget, setDragTarget] = useState<number>()
  const dragged = useRef(false)

  function move(from: number, to: number) {
    if (disabled || from === to || to < 0 || to >= colors.length) return
    const reordered = [...colors]
    reordered.splice(to, 0, ...reordered.splice(from, 1))
    setIndex(to)
    onChange(reordered)
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>) {
    const drag = dragStart.current
    if (!drag || drag.id !== event.pointerId) return
    if (dragged.current && dragTarget !== undefined) move(drag.index, dragTarget)
    dragStart.current = undefined
    setDragTarget(undefined)
  }

  return (
    <Card className="appearance-card palette-card">
      <CardHeader>
        <CardTitle className="appearance-title">
          <Paintbrush />
          <AnimatedTitle text={t("主题色", "Theme colors")} effect="gradient-text" colors={colors} />
        </CardTitle>
        <CardDescription>{t("可用 1–7 种颜色，第一位为主色。拖动色块调整顺序。", "Use 1–7 colors. The first is primary. Drag swatches to reorder.")}</CardDescription>
      </CardHeader>
      <CardContent className="palette-content">
        <div className="palette-swatches-row">
          <div className="palette-swatches" role="group" aria-label={t("调色板", "Palette")}
            onPointerMove={(event) => {
              const drag = dragStart.current
              if (!drag || drag.id !== event.pointerId || Math.abs(event.clientX - drag.x) < 4 && !dragged.current) return
              dragged.current = true
              const swatch = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-swatch-index]")
              const target = Number(swatch?.dataset.swatchIndex)
              if (Number.isInteger(target)) setDragTarget(target)
            }}
            onPointerUp={finishDrag}
            onPointerCancel={() => { dragStart.current = undefined; setDragTarget(undefined) }}>
            {colors.map((swatch, position) => (
              <button type="button" className="palette-swatch" key={position} disabled={disabled} data-swatch-index={position}
                data-drop-target={dragTarget === position || undefined} title={swatch.toUpperCase()}
                aria-pressed={active === position}
                aria-label={position === 0 ? t(`主色 ${swatch}`, `Primary color ${swatch}`) : t(`第 ${position + 1} 种颜色 ${swatch}`, `Color ${position + 1} ${swatch}`)}
                style={{ "--swatch": swatch } as React.CSSProperties}
                onPointerDown={(event) => {
                  if (event.button !== 0) return
                  dragStart.current = { index: position, x: event.clientX, id: event.pointerId }
                  dragged.current = false
                  event.currentTarget.setPointerCapture(event.pointerId)
                }}
                onClick={(event) => { if (event.detail === 0 || !dragged.current) setIndex(position) }}
                onKeyDown={(event) => {
                  if (!event.altKey || event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
                  event.preventDefault()
                  move(position, position + (event.key === "ArrowLeft" ? -1 : 1))
                }} />
            ))}
          </div>
          <ClickSpark className="palette-action-effect" style={{ width: "fit-content", height: "auto" }}
            sparkColor={color} sparkRadius={16} sparkSize={7} sparkCount={7} duration={400}
            disabled={disabled || reduced}>
            <div className="palette-actions">
              <GlassButton size="sm" material="tinted" className="palette-icon bg-glass-control text-foreground"
                icon={<Minus />} aria-label={t("移除颜色", "Remove color")} disabled={disabled || colors.length === 1}
                onClick={() => { setIndex(Math.max(0, active - 1)); onChange(colors.filter((_, position) => position !== active)) }} />
              <GlassButton size="sm" material="tinted" className="palette-icon bg-glass-control text-foreground"
                icon={<Plus />} aria-label={t("添加颜色", "Add color")} disabled={disabled || colors.length >= maxColors}
                onClick={() => { setIndex(colors.length); onChange([...colors, defaultColors.find((value) => !colors.includes(value)) ?? color]) }} />
              <GlassButton size="sm" material="tinted" className="palette-icon bg-glass-control text-foreground"
                icon={<ArrowLeft />} aria-label={t("左移颜色", "Move color left")} disabled={disabled || active === 0}
                onClick={() => move(active, active - 1)} />
              <GlassButton size="sm" material="tinted" className="palette-icon bg-glass-control text-foreground"
                icon={<ArrowRight />} aria-label={t("右移颜色", "Move color right")} disabled={disabled || active >= colors.length - 1}
                onClick={() => move(active, active + 1)} />
              <GlassButton size="sm" material="tinted" className="palette-icon bg-glass-control text-foreground"
                icon={<RotateCcw />} aria-label={t("恢复默认配色", "Restore default palette")} disabled={disabled}
                onClick={() => { setIndex(0); onChange(defaultColors) }} />
            </div>
          </ClickSpark>
        </div>
        <ColorEditor key={`${active}-${color}`} color={color} disabled={disabled}
          label={active === 0 ? t("主色 HEX", "Primary hex") : t("辅助色 HEX", "Accent hex")}
          onApply={(value) => onChange(colors.map((item, position) => position === active ? value : item))} />
      </CardContent>
    </Card>
  )
}
