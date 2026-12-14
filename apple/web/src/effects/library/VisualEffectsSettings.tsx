import { ChevronDown, Sparkles } from "lucide-react"
import { useId } from "react"
import { GlassLayer } from "@/components/liquid-glass/glass-layer"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useI18n } from "@/i18n"
import { dashboardEffectOptions } from "./dashboard"
import { microVariants, textVariants } from "./text-micro"
import type { VisualEffects } from "./preferences"

function EffectChoice<T extends string>({ label, value, options, disabled, onChange }: {
  label: string
  value: T
  options: readonly { id: T; label: string; english: string }[]
  disabled: boolean
  onChange: (value: T) => void
}) {
  const id = useId()
  const { t } = useI18n()
  return (
    <Field className="visual-effect-choice" data-disabled={disabled}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select value={value} disabled={disabled} onValueChange={(next) => {
        const option = options.find((entry) => entry.id === next)
        if (option) onChange(option.id)
      }}>
        <SelectTrigger id={id} data-glass-host="" className="visual-effect-trigger">
          <GlassLayer material="clear" tint={0.22} blur={12} live swell={false} pull={false} />
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper" align="start">
          <SelectGroup>
            {options.map((option) => <SelectItem key={option.id} value={option.id}>{t(option.label, option.english)}</SelectItem>)}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  )
}

const panelOptions = dashboardEffectOptions.map(({ value, label, englishLabel }) => ({ id: value, label, english: englishLabel }))
const readoutOptions = textVariants.filter(({ id }) => id === "none" || id === "shiny-text" || id === "gradient-text")

const textPlaces = [
  ["navigationText", "当前导航项", "Active navigation item"],
  ["connectionText", "连接标题", "Connection heading"],
  ["profileText", "配置详情名称", "Profile workbench title"],
] as const

const microPlaces = [
  ["feedback", "连接状态", "Connection status"],
  ["toast", "通知提示", "Notifications"],
] as const

const pagePlaces = [
  ["profiles", "配置卡片", "Profile cards"],
  ["proxies", "策略组列表", "Proxy groups"],
  ["connections", "实时连接", "Connection list"],
  ["rules", "规则列表", "Rules list"],
  ["logs", "日志列表", "Log list"],
  ["settings", "设置面板", "Settings panels"],
  ["palette", "主题配色区", "Theme palette"],
] as const

export function VisualEffectsSettings({ effects, disabled, onChange }: {
  effects: VisualEffects
  disabled: boolean
  onChange: (effects: VisualEffects) => void
}) {
  const { t } = useI18n()
  const update = <Key extends keyof VisualEffects>(key: Key, value: VisualEffects[Key]) =>
    onChange({ ...effects, [key]: value })

  return (
    <Card className="appearance-card">
      <CardHeader>
        <CardTitle className="appearance-title"><Sparkles /> {t("界面动效", "Interface effects")}</CardTitle>
        <CardDescription>{t("按位置独立选择 React Bits 动效。", "Choose a React Bits effect independently for each part of the app.")}</CardDescription>
      </CardHeader>
      <CardContent className="visual-effect-settings">
        <div className="visual-effect-grid">
          <EffectChoice label={t("首页面板", "Overview panels")} value={effects.panels} disabled={disabled}
            options={panelOptions} onChange={(value) => update("panels", value)} />
          <EffectChoice label={t("连接按钮", "Connect button")} value={effects.primaryAction} disabled={disabled}
            options={panelOptions} onChange={(value) => update("primaryAction", value)} />
          <EffectChoice label={t("页面标题", "Page titles")} value={effects.heading} disabled={disabled}
            options={textVariants} onChange={(value) => update("heading", value)} />
        </div>
        <details className="visual-effect-group">
          <summary>{t("导航、数值与通知", "Navigation, readouts and feedback")}<ChevronDown size={16} aria-hidden /></summary>
          <div className="visual-effect-grid">
            {textPlaces.map(([key, chinese, english]) => (
              <EffectChoice key={key} label={t(chinese, english)} value={effects[key]} disabled={disabled}
                options={textVariants} onChange={(value) => update(key, value)} />
            ))}
            <EffectChoice label={t("实时速率数值", "Live speed readouts")} value={effects.metricText} disabled={disabled}
              options={readoutOptions} onChange={(value) => update("metricText", value)} />
            {microPlaces.map(([key, chinese, english]) => (
              <EffectChoice key={key} label={t(chinese, english)} value={effects[key]} disabled={disabled}
                options={microVariants} onChange={(value) => update(key, value)} />
            ))}
          </div>
        </details>
        <details className="visual-effect-group">
          <summary>{t("各页面的面板与列表", "Panels and lists across the app")}<ChevronDown size={16} aria-hidden /></summary>
          <div className="visual-effect-grid">
            {pagePlaces.map(([key, chinese, english]) => (
              <EffectChoice key={key} label={t(chinese, english)} value={effects[key]} disabled={disabled}
                options={panelOptions} onChange={(value) => update(key, value)} />
            ))}
          </div>
        </details>
      </CardContent>
    </Card>
  )
}
