import { OriginalScene } from "../../../../../src/experience/OriginalScene"
import { isOriginal } from "../../../../../src/experience/sceneTypes"
import { Check, Search } from "lucide-react"
import { memo, useEffect, useId, useMemo, useRef, useState } from "react"
import { GlassLayer } from "@/components/liquid-glass/glass-layer"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useI18n } from "@/i18n"
import { backgroundLabels, effects, type Effect } from "../../../../../src/theme/backgroundCatalog"
import { PreviewRenderer } from "../../../../../src/theme/previewRenderer"
import { StillScene, useReducedMotion, WallpaperScene } from "./scene"
import { useVisualEffects } from "../library/preferences"
import { PreviewQueue } from "./PreviewQueue"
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
  const {graphics}=useVisualEffects()
  const name = selectedBackground(value)
  if (name === "solid") return null
  return (
    <div className="apple-wallpaper" data-wallpaper-effect={name} aria-hidden="true">
      {isOriginal(name)?<OriginalScene name={name} colors={colors} dark={dark} balanced={graphics==="balanced"} animated={graphics!=="static"}/>:<WallpaperScene key={name} name={name} dark={dark} colors={colors} />}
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
  const [preview, setPreview] = useState<BackgroundID>()
  const { graphics, liveGlass } = useVisualEffects()
  const [renderer] = useState(() => new PreviewRenderer())
  const [queue] = useState(() => new PreviewQueue())
  const gallery = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  const theme = useMemo(() => ({ key: JSON.stringify([dark, colors, reduced]), dark, colors, reduced }), [dark, colors, reduced])
  useEffect(() => {
    const host = gallery.current
    return () => {
      setTimeout(() => {
        if (!host?.isConnected) {
          queue.destroy()
          renderer.destroy()
        }
      }, 0)
    }
  }, [queue, renderer])
  const name = selectedBackground(value)
  const query = search.trim().toLowerCase()
  const hasMatches = backgrounds.some((item) => matches(query, item))

  function thumbnail(item: BackgroundID, order: number) {
    if (isOriginal(item)) return <OriginalScene name={item} colors={colors} dark={dark} small animated={graphics!=="static"&&(order===-1||preview===item)}/>
    if (item === "solid") return <span className="wallpaper-solid" />
    if (graphics === "static") return <StillScene name={item} dark={dark} />
    return <WallpaperThumbnail key={item} name={item} theme={theme} renderer={renderer} queue={queue} order={order}
      play={order === -1 || preview === item} />
  }

  return (
    <Card className="wallpaper-picker">
      <CardHeader>
        <CardTitle>{t("动态背景", "Animated backgrounds")}</CardTitle>
        <CardDescription>{t(`${effects.length} 款动态背景`, `${effects.length} animated backgrounds`)}</CardDescription>
      </CardHeader>
      <CardContent ref={gallery} className="wallpaper-picker-content">
        <div className="wallpaper-preview" aria-hidden="true">
          <div className="wallpaper-preview-image">
            {thumbnail(name, -1)}
          </div>
          <div className="wallpaper-preview-label">
            <span>{name === "solid" ? labelFor(name) : englishName(name)}</span>
            {name !== "solid" && !isEnglish && <span>{backgroundLabels[name]}</span>}
          </div>
        </div>
        <Field className="wallpaper-search" data-disabled={disabled} data-glass-host="">
          <GlassLayer material="clear" tint={0.20} blur={12} live={liveGlass} swell={false} pull={false} />
          <FieldLabel className="sr-only" htmlFor={searchId}>{t("搜索动态背景", "Search animated backgrounds")}</FieldLabel>
          <Search className="wallpaper-search-icon" size={16} aria-hidden="true" />
          <Input id={searchId} type="search" value={search} placeholder={t("搜索动态背景", "Search animated backgrounds")}
            onChange={(event) => setSearch(event.currentTarget.value)} disabled={disabled} />
        </Field>
        <div className="wallpaper-grid" role="group" aria-label={t("选择动态背景", "Choose an animated background")}>
          {backgrounds.map((item, index) => {
            const active = item === name
            return (
              <button key={item} type="button" className="wallpaper-tile" data-wallpaper-id={item}
                onPointerEnter={(event) => { if (event.pointerType !== "touch") setPreview(item) }}
                onPointerLeave={() => setPreview(undefined)}
                onFocus={() => setPreview(item)} onBlur={() => setPreview(undefined)}
                aria-pressed={active} hidden={!matches(query, item)} disabled={disabled} onClick={() => onChange(item)}>
                <span className="wallpaper-tile-image">
                  {thumbnail(item, index)}
                  {active && <span className="wallpaper-tile-check"><Check size={14} aria-hidden="true" /></span>}
                </span>
                <span className="wallpaper-tile-name">{labelFor(item)}</span>
                {item !== "solid" && !isEnglish && <span className="wallpaper-tile-original">{englishName(item)}</span>}
              </button>
            )
          })}
        </div>
        {!hasMatches && <p className="wallpaper-empty" role="status">{t("没有匹配的动态背景。", "No matching backgrounds.")}</p>}
      </CardContent>
    </Card>
  )
}
