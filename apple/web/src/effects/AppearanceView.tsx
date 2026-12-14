import { Check, ImagePlus, MousePointer2, RotateCcw, ScanLine, SlidersHorizontal, WandSparkles } from "lucide-react"
import { useId, useRef, useState } from "react"
import { RangeSlider } from "@/components/liquid-glass/controls/RangeSlider"
import { GlassButton } from "@/components/liquid-glass/glass-button"
import { GlassLayer } from "@/components/liquid-glass/glass-layer"
import { GlassTabs } from "@/components/liquid-glass/glass-tabs"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { messageOf, type Preferences } from "@/runtime"
import { BackgroundPicker } from "./backgrounds"
import { cursorOptions, type CursorEffect } from "./cursors/catalog"
import { dashboardArtOptions, readArtImage } from "./illustrations/artwork"
import { Illustration } from "./illustrations/Illustration"
import "./appearance.css"

type VisualPreferences = Pick<Preferences, "background" | "cursor" | "dashboardArt" | "artImages">

export function AppearanceView({ preferences, dark, busy, glassTransparency, glassReady, onGlassChange, onChange }: {
  preferences: VisualPreferences
  dark: boolean
  busy: boolean
  glassTransparency: number
  glassReady: boolean
  onGlassChange: (value: number) => void
  onChange: (change: Partial<VisualPreferences>) => Promise<void>
}) {
  const fileId = useId()
  const cursorId = useId()
  const fileInput = useRef<HTMLInputElement>(null)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState("")
  const art = preferences.dashboardArt
  const photoMode = art === "strands" ? undefined : art
  const image = photoMode && preferences.artImages[photoMode]
  const locked = busy || working

  async function commit(change: Partial<VisualPreferences>) {
    setError("")
    try {
      await onChange(change)
    } catch (problem) {
      setError(messageOf(problem))
    }
  }

  async function upload(file?: File) {
    if (!file || !photoMode || locked) return
    setWorking(true)
    setError("")
    try {
      const image = await readArtImage(file)
      await onChange({ artImages: { ...preferences.artImages, [photoMode]: image } })
    } catch (problem) {
      setError(messageOf(problem))
    } finally {
      setWorking(false)
    }
  }

  function restoreExample() {
    if (!photoMode) return
    const artImages = { ...preferences.artImages }
    delete artImages[photoMode]
    void commit({ artImages })
  }

  return (
    <div className="appearance-page">
      <Card className="appearance-card glass-settings">
        <CardHeader>
          <CardTitle className="appearance-title"><SlidersHorizontal /> 玻璃材质</CardTitle>
          <CardDescription>调整按钮、侧栏控件与面板的透光程度。</CardDescription>
        </CardHeader>
        <CardContent className="glass-setting-range">
          <RangeSlider label="玻璃透明度" value={glassTransparency} min={0} max={100} step={1}
            startIcon="none" endIcon="none" showValue={false} color={dark ? "#c7aaff" : "#6f51a9"}
            onChange={(value) => { if (glassReady) onGlassChange(value) }} />
          <output className="glass-setting-value" aria-label="当前玻璃透明度">{glassTransparency}%</output>
        </CardContent>
      </Card>

      <Card className="appearance-card">
        <div className="instrument-editor">
          <div className="instrument-preview" key={art} data-art={art} aria-hidden="true">
            <div className="instrument-preview-shader"><Illustration art={art} image={image || undefined} preview /></div>
            <div className="instrument-preview-label">
              <ScanLine size={14} />
              {image ? "自定义图片" : art === "strands" ? "连接时光带更活跃" : "React Bits 示例图"}
            </div>
          </div>
          <div className="instrument-editor-controls">
            <CardHeader>
              <CardTitle className="appearance-title"><WandSparkles /> 连接仪表</CardTitle>
              <CardDescription>在概览页移动指针或轻点画面，即可与动效互动。</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="instrument-art-tabs" aria-disabled={locked}>
                <GlassTabs options={dashboardArtOptions} value={art} aria-label="连接仪表效果" className="instrument-art-track"
                  onValueChange={(dashboardArt) => { if (!locked && dashboardArt !== art) void commit({ dashboardArt }) }}
                  highlightClassName="bg-glass-highlight" />
              </div>
              {photoMode && (
                <div className="instrument-upload">
                  <input ref={fileInput} id={fileId} type="file" accept="image/*" hidden
                    onChange={(event) => {
                      const file = event.currentTarget.files?.item(0)
                      event.currentTarget.value = ""
                      void upload(file ?? undefined)
                    }} />
                  <GlassButton icon={<ImagePlus />} iconPosition="start" size="md" material="tinted" className="bg-primary text-primary-foreground"
                    disabled={locked} onClick={() => fileInput.current?.click()}>
                    {working ? "正在读取" : image ? "更换图片" : "选择图片"}
                  </GlassButton>
                  {image && <GlassButton icon={<RotateCcw />} iconPosition="start" size="md" material="tinted"
                    className="bg-accent text-accent-foreground" disabled={locked} onClick={restoreExample}>恢复示例</GlassButton>}
                </div>
              )}
              {error && <p className="appearance-error" role="alert">{error}</p>}
            </CardContent>
          </div>
        </div>
      </Card>

      <Card className="appearance-card">
        <CardHeader>
          <CardTitle className="appearance-title"><MousePointer2 /> 光标效果</CardTitle>
          <CardDescription>在应用内显示所选自定义指针。</CardDescription>
        </CardHeader>
        <CardContent>
          <Field orientation="horizontal" className="cursor-picker">
            <div>
              <FieldLabel htmlFor={cursorId}>当前光标</FieldLabel>
              <FieldDescription>{cursorOptions.find(({ value }) => value === preferences.cursor)?.label}</FieldDescription>
            </div>
            <Select value={preferences.cursor} disabled={locked} onValueChange={(cursor) => void commit({ cursor: cursor as CursorEffect })}>
              <SelectTrigger id={cursorId} className="cursor-select" data-glass-host="">
                <GlassLayer material="clear" tint={0.22} blur={12} live swell={false} pull={false} />
                <SelectValue placeholder="液态玻璃" />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectGroup>
                  {cursorOptions.map(({ value, name }) => <SelectItem value={value} key={value}>{name}</SelectItem>)}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        </CardContent>
      </Card>
      <BackgroundPicker value={preferences.background} dark={dark} onChange={(background) => void commit({ background })} disabled={locked} />
      <p className="appearance-status" role="status"><Check size={14} aria-hidden="true" /> {busy ? "正在应用" : "改动自动保存"}</p>
    </div>
  )
}
