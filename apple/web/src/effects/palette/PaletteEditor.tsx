import { ArrowLeft, ArrowRight, Minus, Paintbrush, Plus, RotateCcw } from "lucide-react"
import { useLayoutEffect, useState } from "react"
import { ColorPicker, ColorPickerArea, ColorPickerAreaThumb, ColorPickerSlider, ColorPickerSliderThumb } from "@ui-sdk/react/color-picker"
import { GlassButton } from "@/components/liquid-glass/glass-button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { DashboardEffect } from "@/effects/library/dashboard"
import { AnimatedTitle } from "@/effects/library/text-micro"
import { useI18n } from "@/i18n"
import { ViewGlassField } from "@/views/common"
import { defaultColors, isHex, maxColors } from "./theme"
import { Swatches } from "./Swatches"
import { reorder } from "./reorder"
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

export function PaletteEditor({ colors: saved, disabled, onChange }: {
  colors: string[]; disabled: boolean; onChange: (colors: string[]) => void
}) {
  const { t } = useI18n()
  const [index, setIndex] = useState(0)
  const [pendingMove, setPendingMove] = useState<{ colors: string[]; original: string[]; index: number }>()
  const colors = disabled && pendingMove ? pendingMove.colors : saved
  const active = Math.min(index, colors.length - 1)
  const color = colors[active]

  // Keep the swatches in place during the native save. Restore the previous
  // selection if the parent rejected the new palette.
  useLayoutEffect(() => {
    if (!pendingMove || disabled) return
    if (saved === pendingMove.original) setIndex(pendingMove.index)
    setPendingMove(undefined)
  }, [pendingMove, disabled, saved])

  function move(from: number, to: number) {
    if (disabled) return
    const ordered = reorder(colors, from, to)
    if (ordered === colors) return
    setPendingMove({ colors: ordered, original: colors, index: active })
    setIndex(to)
    onChange(ordered)
  }

  return (
    <Card className="appearance-card palette-card">
      <CardHeader>
        <CardTitle className="appearance-title">
          <Paintbrush />
          <AnimatedTitle text={t("主色组", "Primary palette")} effect="gradient-text" colors={colors} />
        </CardTitle>
        <CardDescription>{t("光球和动态背景按顺序使用 1–7 种主色。第一种还用于按钮和选中标记。拖动色块可排序。", "Use 1–7 colors for the orb and backgrounds. The first also colors buttons and selections. Drag to reorder.")}</CardDescription>
      </CardHeader>
      <CardContent className="palette-content">
        <div className="palette-swatches-row">
          <Swatches colors={colors} active={active} disabled={disabled} select={setIndex} move={move} />
          <div className="palette-action-effect">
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
                icon={<RotateCcw />} aria-label={t("恢复默认主色组", "Restore default primary palette")} disabled={disabled}
                onClick={() => { setIndex(0); onChange(defaultColors) }} />
            </div>
          </div>
        </div>
        <ColorEditor key={`${active}-${color}`} color={color} disabled={disabled}
          label={t("主色 ","Primary ")+(active+1)+" · HEX"}
          onApply={(value) => onChange(colors.map((item, position) => position === active ? value : item))} />
      </CardContent>
    </Card>
  )
}
