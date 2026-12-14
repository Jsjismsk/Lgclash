import { Sparkles } from "lucide-react"
import { useId } from "react"
import { GlassLayer } from "@/components/liquid-glass/glass-layer"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useI18n } from "@/i18n"
import { dashboardEffectOptions, type DashboardEffectId } from "./dashboard"
import { connectFeedbackEffects, panelEdgeEffects, type VisualEffects } from "./preferences"

function EffectChoice<T extends DashboardEffectId>({ label, value, choices, disabled, onChange }: {
  label: string
  value: T
  choices: readonly T[]
  disabled: boolean
  onChange: (value: T) => void
}) {
  const id = useId()
  const { t } = useI18n()

  return (
    <Field className="visual-effect-choice" data-disabled={disabled}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select value={value} disabled={disabled} onValueChange={(next) => {
        const choice = choices.find((item) => item === next)
        if (choice) onChange(choice)
      }}>
        <SelectTrigger id={id} data-glass-host="" className="visual-effect-trigger">
          <GlassLayer material="clear" tint={0.22} blur={12} live swell={false} pull={false} />
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper" align="start">
          <SelectGroup>
            {choices.map((choice) => {
              if (choice === "none") return <SelectItem key={choice} value={choice}>{t("无动效", "None")}</SelectItem>
              const option = dashboardEffectOptions.find(({ value }) => value === choice)
              return option && <SelectItem key={choice} value={choice}>{t(option.label, option.englishLabel)}</SelectItem>
            })}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  )
}

export function VisualEffectsSettings({ effects, disabled, onChange }: {
  effects: VisualEffects
  disabled: boolean
  onChange: (effects: VisualEffects) => void
}) {
  const { t } = useI18n()
  return (
    <Card className="appearance-card">
      <CardHeader>
        <CardTitle className="appearance-title"><Sparkles /> {t("首页动效", "Overview effects")}</CardTitle>
      </CardHeader>
      <CardContent className="visual-effect-grid">
        <EffectChoice label={t("控制面板描边", "Control panel border")} value={effects.panelEdge} disabled={disabled}
          choices={panelEdgeEffects} onChange={(panelEdge) => onChange({ ...effects, panelEdge })} />
        <EffectChoice label={t("连接按钮反馈", "Connect button feedback")} value={effects.connectFeedback} disabled={disabled}
          choices={connectFeedbackEffects} onChange={(connectFeedback) => onChange({ ...effects, connectFeedback })} />
      </CardContent>
    </Card>
  )
}
