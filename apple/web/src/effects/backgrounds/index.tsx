import { Check, Search } from "lucide-react"
import { memo, useId, useState } from "react"
import { GlassLayer } from "@/components/liquid-glass/glass-layer"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { backgroundLabels, effects, type Effect } from "../../../../../src/theme/backgroundCatalog"
import { backgroundFrame, WallpaperScene } from "./scene"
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

function backgroundName(name: BackgroundID) {
  return name === "solid" ? "纯色" : backgroundLabels[name]
}

function matches(query: string, name: BackgroundID) {
  if (!query) return true
  if (name === "solid") return "纯色 solid".includes(query)
  return `${backgroundLabels[name]} ${englishName(name)} ${name}`.toLowerCase().includes(query)
}

export const AnimatedBackground = memo(function AnimatedBackground({ value, dark }: {
  value?: BackgroundID
  dark: boolean
}) {
  const name = selectedBackground(value)
  if (name === "solid") return null
  return (
    <div className="apple-wallpaper" data-wallpaper-effect={name} aria-hidden="true">
      <WallpaperScene key={name} name={name} dark={dark} />
    </div>
  )
})

export function BackgroundPicker({ value, dark, onChange, disabled }: {
  value?: BackgroundID
  dark: boolean
  onChange: (value: BackgroundID) => void
  disabled?: boolean
}) {
  const searchId = useId()
  const [search, setSearch] = useState("")
  const name = selectedBackground(value)
  const query = search.trim().toLowerCase()
  const options = backgrounds.filter((item) => matches(query, item))

  return (
    <Card className="wallpaper-picker">
      <CardHeader>
        <CardTitle>动态背景</CardTitle>
        <CardDescription>{effects.length} 款 React Bits 背景</CardDescription>
      </CardHeader>
      <CardContent className="wallpaper-picker-content">
        <div className="wallpaper-preview" aria-hidden="true">
          <div className="wallpaper-preview-image">
            {name === "solid" ? <span className="wallpaper-solid" /> : <WallpaperScene name={name} dark={dark} />}
          </div>
          <div className="wallpaper-preview-label">
            <span>{name === "solid" ? "纯色" : englishName(name)}</span>
            {name !== "solid" && <span>{backgroundLabels[name]}</span>}
          </div>
        </div>
        <Field className="wallpaper-search" data-disabled={disabled} data-glass-host="">
          <GlassLayer material="clear" tint={0.20} blur={12} live swell={false} pull={false} />
          <FieldLabel className="sr-only" htmlFor={searchId}>搜索动态背景</FieldLabel>
          <Search className="wallpaper-search-icon" size={16} aria-hidden="true" />
          <Input id={searchId} type="search" value={search} placeholder="搜索动态背景"
            onChange={(event) => setSearch(event.currentTarget.value)} disabled={disabled} />
        </Field>
        <div className="wallpaper-grid" role="group" aria-label="选择动态背景">
          {options.map((item) => {
            const active = item === name
            return (
              <button key={item} type="button" className="wallpaper-tile" data-wallpaper-id={item}
                aria-pressed={active} disabled={disabled} onClick={() => onChange(item)}>
                <span className="wallpaper-tile-image">
                  {item === "solid" ? <span className="wallpaper-solid" /> :
                    <img src={backgroundFrame(item, dark)} alt="" loading="lazy" decoding="async" />}
                  {active && <span className="wallpaper-tile-check"><Check size={14} aria-hidden="true" /></span>}
                </span>
                <span className="wallpaper-tile-name">{backgroundName(item)}</span>
                {item !== "solid" && <span className="wallpaper-tile-original">{englishName(item)}</span>}
              </button>
            )
          })}
        </div>
        {options.length === 0 && <p className="wallpaper-empty" role="status">没有匹配的动态背景。</p>}
      </CardContent>
    </Card>
  )
}
