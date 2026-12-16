import { useEffect, useRef, useState } from "react"
import { Gauge, X } from "lucide-react"
import { GlassButton } from "@/components/liquid-glass/glass-button"
import { GlassTabs } from "@/components/liquid-glass/glass-tabs"
import { useI18n } from "@/i18n"
import { graphicsRenderer } from "@/effects/graphics"
import { useVisualEffects } from "@/effects/library/preferences"
import { windowsHandler } from "@/windows"
import { sceneFrameCount, setMotionBudget, type MotionBudget } from "../../../src/theme/sceneFrames"
import { motionBudget, rendererName, summarizeFrames } from "./monitorSamples"
import "./performance.css"

const key = "lgclash.windows.motion-budget"
function readMode() {
  try { return motionBudget(localStorage.getItem(key)) }
  catch { return "auto" as const }
}

// Counters only run while this inspector is visible. The UI clock and the
// wallpaper clock are independent, neither is a scan-out measurement.
function useSamples() {
  const [timing, setTiming] = useState<ReturnType<typeof summarizeFrames>>()
  const [gpu, setGpu] = useState<(number | null)[]>([])
  useEffect(() => {
    let frame = 0, timer = 0, generation = 0
    function sync() {
      const session = ++generation
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      if (document.hidden) return
      let start = performance.now(), last = start, paints = sceneFrameCount()
      const intervals: number[] = []
      function sample(now: number) {
        if (now > last) intervals.push(now - last)
        last = now
        if (now - start >= 1000) {
          const count = sceneFrameCount()
          setTiming(summarizeFrames(intervals, (now - start) / 1000, count - paints))
          paints = count
          intervals.length = 0
          start = now
        }
        frame = requestAnimationFrame(sample)
      }
      async function measure() {
        const result = await windowsHandler()?.postMessage({ action: "graphicsSample" }).catch(() => null)
        if (session !== generation) return
        const value = typeof result === "number" && Number.isFinite(result) ? result : null
        setGpu(history => [...history.slice(-29), value])
        timer = window.setTimeout(measure, 1000)
      }
      frame = requestAnimationFrame(sample)
      void measure()
    }
    sync()
    document.addEventListener("visibilitychange", sync)
    return () => {
      ++generation
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", sync)
    }
  }, [])
  return { timing, gpu }
}

function Inspector({ mode, onMode, close }: {
  mode: MotionBudget
  onMode: (next: MotionBudget) => void
  close: () => void
}) {
  const { t } = useI18n()
  const { graphics } = useVisualEffects()
  const { timing, gpu } = useSamples()
  const usage = gpu.at(-1)
  const label = t("渲染性能", "Rendering performance")
  return (
    <aside id="performance" className="performance-panel" aria-label={label}>
      <header>
        <div>
          <h2>{label}</h2>
          <p title={graphicsRenderer}>{rendererName(graphicsRenderer) || "WebView2"}</p>
        </div>
        <GlassButton icon={<X />} size="sm" material="tinted" className="w-8 px-0! bg-glass-control text-foreground"
          pull={false} onClick={close} aria-label={t("关闭性能监视器", "Close monitor")} />
      </header>
      <div className="performance-gpu">
        <div><strong>GPU · 3D</strong><span>{t("最近 30 秒", "Last 30 seconds")}</span></div>
        <b data-gpu-usage={usage ?? ""}>{usage == null ? "—" : usage.toFixed(1) + "%"}</b>
      </div>
      <div className="performance-history" aria-hidden="true">
        {gpu.map((value, index) => <i key={index} style={{ height: (value ?? 0) + "%" }}
          data-empty={value == null || undefined} data-high={(value ?? 0) >= 85 || undefined} />)}
      </div>
      <dl>
        <div><dt>{t("界面回调", "UI callbacks")}</dt><dd>{timing?.callbacks ?? "—"}<small> Hz</small></dd></div>
        <div><dt>{t("帧间隔 P95", "P95 interval")}</dt><dd>{timing?.interval.toFixed(1) ?? "—"}<small> ms</small></dd></div>
        <div><dt>{t("装饰动效", "Effects")}</dt><dd>{timing?.effects ?? "—"}<small> Hz</small></dd></div>
      </dl>
      {graphics !== "static" && (
        <GlassTabs size="sm" value={mode} className="mode-tabs" highlightClassName="bg-glass-highlight"
          aria-label={t("动效功耗", "Effects power usage")} onValueChange={onMode}
          options={[{ value: "eco", label: t("节能", "Eco") }, { value: "auto", label: t("自动", "Auto") },
            { value: "smooth", label: t("流畅", "Smooth") }]} />
      )}
      <p>{graphics === "static" ? t("已关闭动态背景和光球。", "Wallpaper and orb animations are off.")
        : t("动效上限 " + (mode === "smooth" ? 60 : mode === "eco" ? 15 : 30) + " 帧/秒，空闲时自动降频。",
          "Effects up to " + (mode === "smooth" ? 60 : mode === "eco" ? 15 : 30) + " fps. Slower when idle.")}</p>
      <p>{t("仅统计本窗口 WebView2 图形进程。回调频率不代表屏幕实际帧率。",
        "GPU use covers this WebView2 process. Callback rate may differ from displayed FPS.")}</p>
    </aside>
  )
}

export function PerformanceMonitor() {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState(readMode)
  const trigger = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    setMotionBudget(mode)
    try { localStorage.setItem(key, mode) } catch { /* Keep the choice for this session. */ }
  }, [mode])
  function close() {
    setOpen(false)
    trigger.current?.querySelector("button")?.focus({ preventScroll: true })
  }
  useEffect(() => {
    if (!open) return
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector("dialog[open]")) close()
    }
    window.addEventListener("keydown", esc)
    return () => window.removeEventListener("keydown", esc)
  }, [open])
  const label = t("渲染性能", "Rendering performance")
  return <>
    <span ref={trigger} className="inline-flex">
      <GlassButton material="tinted" icon={<Gauge />} size="sm" className="w-8 px-0! bg-glass-control text-foreground"
        pull={false} title={label} aria-label={label} aria-expanded={open} aria-controls={open ? "performance" : undefined}
        data-performance-toggle="" onClick={() => setOpen(value => !value)} />
    </span>
    {open && <Inspector mode={mode} onMode={setMode} close={close} />}
  </>
}
