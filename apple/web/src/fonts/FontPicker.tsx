import { Type } from "lucide-react"
import { useId, useState } from "react"
import { GlassLayer } from "@/components/liquid-glass/glass-layer"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useI18n } from "@/i18n"
import { useVisualEffects } from "@/effects/library/preferences"
import { fontGroups, fontStack, normalizeFont, type AppFont } from "./index"

export function FontPicker({ value, onChange, disabled }: {
  value: AppFont
  onChange: (font: AppFont) => void
  disabled: boolean
}) {
  const { t } = useI18n()
  const { liveGlass } = useVisualEffects()
  const id = useId()
  const [preview, setPreview] = useState<AppFont>()

  function choice(font: AppFont, label: string) {
    return (
      <SelectItem key={font} value={font} data-font-option={font} textValue={label}
        onFocus={() => setPreview(font)}>
        <span style={{ fontFamily: fontStack(font) }}>{label}</span>
      </SelectItem>
    )
  }

  return (
    <Card className="appearance-card glass-settings">
      <CardHeader>
        <CardTitle className="appearance-title"><Type aria-hidden /> {t("界面字体", "Interface font")}</CardTitle>
        <CardDescription data-font-preview={preview ?? value} style={{ fontFamily: fontStack(preview ?? value) }}>
          {t("网络连接 · Lgclash 123", "Lgclash · Network 123")}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <Field data-disabled={disabled}>
            <FieldLabel className="sr-only" htmlFor={id}>{t("界面字体", "Interface font")}</FieldLabel>
            <Select value={value} disabled={disabled} onValueChange={(next) => onChange(normalizeFont(next))}
              onOpenChange={(opened) => { if (!opened) setPreview(undefined) }}>
              <SelectTrigger id={id} data-font-picker="" data-glass-host="">
                <GlassLayer material="clear" tint={0.22} blur={12} live={liveGlass} swell={false} pull={false} />
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="end" className="max-h-80">
                <SelectGroup>{choice("system", t("跟随系统", "System default"))}</SelectGroup>
                {fontGroups.map((group) => (
                  <SelectGroup key={group.name[1]}>
                    <SelectLabel>{t(...group.name)}</SelectLabel>
                    {group.fonts.map(([id, name, chinese]) => choice(id, chinese ? t(chinese, name) : name))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </FieldGroup>
      </CardContent>
    </Card>
  )
}
