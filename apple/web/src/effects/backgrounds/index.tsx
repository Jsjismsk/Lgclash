import { Check, Search } from "lucide-react"
import { memo, useEffect, useId, useRef, useState } from "react"
import { GlassLayer } from "@/components/liquid-glass/glass-layer"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useI18n } from "@/i18n"
import { backgroundLabels, effects, type Effect } from "../../../../../src/theme/backgroundCatalog"
import { PreviewRenderer } from "../../../../../src/theme/previewRenderer"
import { useReducedMotion, WallpaperScene } from "./scene"
import { WallpaperThumbnail } from "./Thumbnail"
import "./wallpaper.css"

export type BackgroundID = Effect | "solid"
export const defaultBackground: BackgroundID = "solid"
const backgrounds = [defaultBackground, ...effects]

function selectedBackground(value: BackgroundID | undefined): BackgroundID {
  return value && backgrounds.includes(value) ? value : defaultBackground
}

function englishName(name: Effect) {
  return name.replace(/([a-z])([A-Z])|([A-Z])([A-Z][a-z])/g, "$1$3 $2$4")
}

function matches(query: string, name: BackgroundID) {
  if (!query) return true
  if (name === "solid") return "纯色 solid".includes(query)
  return `${backgroundLabels[name]} ${englishName(name)} ${name}`.toLowerCase().includes(query)
}

export const AnimatedBackground = memo(function AnimatedBackground({ value, dark, colors }: {
  value?: BackgroundID
  dark: boolean
  colors: string[]
}) {
  const name = selectedBackground(value)
  if (name === "solid") return null
  return (
    <div className="apple-wallpaper" data-wallpaper-effect={name} aria-hidden="true">
      <WallpaperScene key={name} name={name} dark={dark} colors={colors} />
    </div>
  )
})

export function BackgroundPicker({ value, dark, colors, onChange, disabled }: {
  value?: BackgroundID
  dark: boolean
  colors: string[]
  onChange: (value: BackgroundID) => void
  disabled?: boolean
}) {
  const { t, language } = useI18n()
  const isEnglish = language === "en"
  const labelFor = (item: BackgroundID) => item === "solid" ? t("纯色", "Solid color") : t(backgroundLabels[item], englishName(item))
  const searchId = useId()
  const [search, setSearch] = useState("")
  const [renderer] = useState(() => new PreviewRenderer())
  const gallery = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  useEffect(() => {
    const host = gallery.current
    return () => queueMicrotask(() => { if (!host?.isConnected) renderer.destroy() })
  }, [renderer])
  const name = selectedBackground(value)
  const query = search.trim().toLowerCase()
  const options = backgrounds.filter((item) => matches(query, item))

  return (
    <Card className="wallpaper-picker">
      <CardHeader>
        <CardTitle>{t("动态背景", "Animated backgrounds")}</CardTitle>
        <CardDescription>{t(`${effects.length} 款 React Bits 背景`, `${effects.length} React Bits backgrounds`)}</CardDescription>
      </CardHeader>
      <CardContent ref={gallery} className="wallpaper-picker-content">
        <div className="wallpaper-preview" aria-hidden="true">
          <div className="wallpaper-preview-image">
            {name === "solid" ? <span className="wallpaper-solid" /> : <WallpaperThumbnail key={name} name={name} dark={dark} colors={colors} renderer={renderer} reduced={reduced} />}
          </div>
          <div className="wallpaper-preview-label">
            <span>{name === "solid" ? labelFor(name) : englishName(name)}</span>
            {name !== "solid" && !isEnglish && <span>{backgroundLabels[name]}</span>}
          </div>
        </div>
        <Field className="wallpaper-search" data-disabled={disabled} data-glass-host="">
          <GlassLayer material="clear" tint={0.20} blur={12} live swell={false} pull={false} />
          <FieldLabel className="sr-only" htmlFor={searchId}>{t("搜索动态背景", "Search animated backgrounds")}</FieldLabel>
          <Search className="wallpaper-search-icon" size={16} aria-hidden="true" />
          <Input id={searchId} type="search" value={search} placeholder={t("搜索动态背景", "Search animated backgrounds")}
            onChange={(event) => setSearch(event.currentTarget.value)} disabled={disabled} />
        </Field>
        <div className="wallpaper-grid" role="group" aria-label={t("选择动态背景", "Choose an animated background")}>
          {options.map((item) => {
            const active = item === name
            return (
              <button key={item} type="button" className="wallpaper-tile" data-wallpaper-id={item}
                aria-pressed={active} disabled={disabled} onClick={() => onChange(item)}>
                <span className="wallpaper-tile-image">
                  {item === "solid" ? <span className="wallpaper-solid" /> :
                    <WallpaperThumbnail name={item} dark={dark} colors={colors} renderer={renderer} reduced={reduced} />}
                  {active && <span className="wallpaper-tile-check"><Check size={14} aria-hidden="true" /></span>}
                </span>
                <span className="wallpaper-tile-name">{labelFor(item)}</span>
                {item !== "solid" && !isEnglish && <span className="wallpaper-tile-original">{englishName(item)}</span>}
              </button>
            )
          })}
        </div>
        {options.length === 0 && <p className="wallpaper-empty" role="status">{t("没有匹配的动态背景。", "No matching backgrounds.")}</p>}
      </CardContent>
    </Card>
  )
}
