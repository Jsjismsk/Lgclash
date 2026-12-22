import { RoleEditor } from "../../../../src/experience/RoleEditor"
import { readRoles,type ColorRole } from "../../../../src/theme/palette"
import { defaultColors } from "./palette/theme"
import { HaloPanel } from "../../../../src/experience/Halo"
import { ColorLibrary } from "../../../../src/experience/ColorLibrary"
import { GlyphPanel } from "../../../../src/experience/GlyphPanel"
import { Looks } from "../../../../src/experience/Looks"
import { PerformancePanel } from "../../../../src/experience/PerformancePanel"
import { MotionPanel } from "../../../../src/experience/Studio"
import { Check, MousePointer2, SlidersHorizontal } from "lucide-react"
import { useId, useState } from "react"
import { RangeSlider } from "@/components/liquid-glass/controls/RangeSlider"
import { GlassLayer } from "@/components/liquid-glass/glass-layer"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { FontPicker } from "@/fonts/FontPicker"
import { useI18n } from "@/i18n"
import { messageOf, type Preferences } from "@/runtime"
import { PaletteEditor } from "./palette/PaletteEditor"
import { BackgroundPicker } from "./backgrounds"
import { useVisualEffects } from "./library/preferences"
import { cursorOptions, type CursorEffect } from "./cursors/catalog"
import "./appearance.css"

type VisualPreferences = Pick<Preferences, "background" | "cursor" | "colors" | "roles" | "font">

export function AppearanceView({ preferences, dark, busy, glassTransparency, glassReady, onGlassChange, onChange }: {
  preferences: VisualPreferences & Pick<Preferences,"graphicsAcceleration">
  dark: boolean
  busy: boolean
  glassTransparency: number
  glassReady: boolean
  onGlassChange: (value: number) => void
  onChange: (change: Partial<VisualPreferences>) => Promise<void>
}) {
  const { t } = useI18n()
  const { liveGlass,graphics } = useVisualEffects()
  const cursorId = useId()
  const [editingRole,editRole]=useState<ColorRole>()
  const [error, setError] = useState("")
  const cursor = cursorOptions.find(({ value }) => value === preferences.cursor)

  async function commit(change: Partial<VisualPreferences>) {
    setError("")
    try {
      await onChange(change)
    } catch (problem) {
      setError(messageOf(problem))
    }
  }

  return (
    <div className="appearance-page">
      <MotionPanel t={t}/>
      <PerformancePanel t={t} graphics={graphics} automatic={preferences.graphicsAcceleration==="auto"}/>
      <Looks t={t} value={preferences.background} colors={preferences.colors} roles={preferences.roles} busy={busy} apply={async look=>{await onChange({background:look.background,colors:look.colors,roles:look.roles??readRoles(undefined,look.colors)})}}/>
      <GlyphPanel t={t} />
      <ColorLibrary t={t} colors={preferences.colors} busy={busy} apply={colors=>void commit({colors})}/>
      <HaloPanel t={t}/>
      <Card className="appearance-card glass-settings">
        <CardHeader>
          <CardTitle className="appearance-title"><SlidersHorizontal /> {t("玻璃材质", "Glass material")}</CardTitle>
          <CardDescription>{t("调整按钮、侧栏控件与面板的透光程度。", "Adjust how much of the backdrop shows through buttons, sidebar controls, and panels.")}</CardDescription>
        </CardHeader>
        <CardContent className="glass-setting-range">
          <RangeSlider label={t("玻璃透明度", "Glass transparency")} value={glassTransparency} min={0} max={100} step={1}
            startIcon="none" endIcon="none" showValue={false} color={preferences.colors[0]}
            onChange={(value) => { if (glassReady) onGlassChange(value) }} />
          <output className="glass-setting-value" aria-label={t("当前玻璃透明度", "Current glass transparency")}>{glassTransparency}%</output>
        </CardContent>
      </Card>

      <FontPicker value={preferences.font} disabled={busy} onChange={(font) => void commit({ font })} />
      <PaletteEditor colors={preferences.colors} disabled={busy} onChange={(colors) => void commit({ colors })} />
      <RoleEditor t={t} value={preferences.roles} defaults={defaultColors} disabled={busy} active={editingRole}
        choose={editRole} change={roles=>void commit({roles})}/>
      <Card className="appearance-card">
        <CardHeader>
          <CardTitle className="appearance-title"><MousePointer2 /> {t("光标效果", "Pointer effects")}</CardTitle>
          <CardDescription>{t("在应用内显示所选自定义指针。", "Use the selected custom pointer inside the app.")}</CardDescription>
        </CardHeader>
        <CardContent>
          <Field orientation="horizontal" className="cursor-picker">
            <div>
              <FieldLabel htmlFor={cursorId}>{t("当前光标", "Current pointer")}</FieldLabel>
              <FieldDescription>{cursor && t(cursor.label, cursor.englishLabel)}</FieldDescription>
            </div>
            <Select value={preferences.cursor} disabled={busy} onValueChange={(cursor) => void commit({ cursor: cursor as CursorEffect })}>
              <SelectTrigger id={cursorId} className="cursor-select" data-glass-host="">
                <GlassLayer material="clear" tint={0.22} blur={12} live={liveGlass} swell={false} pull={false} />
                <SelectValue placeholder={t("液态玻璃", "Liquid glass")} />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectGroup>
                  {cursorOptions.map(({ value, name, englishName }) => <SelectItem value={value} key={value}>{t(name, englishName)}</SelectItem>)}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        </CardContent>
      </Card>
      <BackgroundPicker value={preferences.background} dark={dark} colors={preferences.colors} onChange={(background) => void commit({ background })} disabled={busy} />
      {error && <p className="appearance-error" role="alert">{error}</p>}
      <p className="appearance-status" role="status"><Check size={14} aria-hidden="true" /> {busy ? t("正在应用", "Applying") : t("改动自动保存", "Changes are saved automatically")}</p>
    </div>
  )
}
