import { useEffect, useState } from "react"
import {
  Activity, ArrowDown, ArrowDownToLine, ArrowRight, ArrowUp, AudioLines, Clock3,
  FileText, GitBranch, Globe2, Power, Shield, Unplug, WandSparkles,
} from "lucide-react"
import { Illustration } from "@/effects/illustrations/Illustration"
import type { DashboardArt } from "@/effects/illustrations/artwork"
import { GlassCard } from "@/components/liquid-glass/glass-card"
import { GlassButton } from "@/components/liquid-glass/glass-button"
import { GlassLayer } from "@/components/liquid-glass/glass-layer"
import { GlassTabs } from "@/components/liquid-glass/glass-tabs"
import { cn } from "@/lib/utils"
import { runtime, type Mode, type Profile, type RuntimeStatus } from "@/runtime"

const modes = [
  { value: "rule", label: "规则", icon: <GitBranch /> },
  { value: "global", label: "全局", icon: <Globe2 /> },
  { value: "direct", label: "直连", icon: <ArrowRight /> },
] satisfies { value: Mode; label: string; icon: React.ReactNode }[]

const modeDescription = {
  rule: "按照当前配置的规则为每条请求选择路由。",
  global: "所有请求均采用 GLOBAL 策略组。",
  direct: "请求直接连接目标，不经过配置中的代理节点。",
}

interface Sample {
  time: number
  down: number
  up: number
  downloaded: number
  uploaded: number
}
const emptySample: Sample = { time: 0, down: 0, up: 0, downloaded: 0, uploaded: 0 }
const sampleCount = 36

function useTraffic(running: boolean, startedAt?: number) {
  const [samples, setSamples] = useState<Sample[]>([])
  useEffect(() => {
    let visible = true
    let timer = 0
    let request = 0
    let previous: Sample | undefined
    setSamples([])

    const refresh = async () => {
      const current = ++request
      if (document.visibilityState === "visible" && running) {
        try {
          const connection = await runtime.connections()
          if (!visible || current !== request) return
          const time = performance.now()
          const seconds = previous ? (time - previous.time) / 1000 : 0
          const downloaded = connection.downloadTotal
          const uploaded = connection.uploadTotal
          const sample = {
            time, downloaded, uploaded,
            down: previous && seconds > 0 ? Math.max(0, (downloaded - previous.downloaded) / seconds) : 0,
            up: previous && seconds > 0 ? Math.max(0, (uploaded - previous.uploaded) / seconds) : 0,
          }
          previous = sample
          setSamples((items) => [...items.slice(-(sampleCount - 1)), sample])
        } catch {
          previous = undefined
        }
      }
      if (visible && current === request && running) timer = window.setTimeout(refresh, 1000)
    }
    const wake = () => {
      window.clearTimeout(timer)
      void refresh()
    }
    wake()
    document.addEventListener("visibilitychange", wake)
    return () => {
      visible = false
      window.clearTimeout(timer)
      document.removeEventListener("visibilitychange", wake)
    }
  }, [running, startedAt])
  return samples
}

function formatBytes(bytes: number, rate = false) {
  const units = ["B", "KiB", "MiB", "GiB", "TiB"]
  let unit = 0
  while (bytes >= 1024 && unit < units.length - 1) {
    bytes /= 1024
    unit++
  }
  return { value: unit ? bytes.toFixed(bytes >= 10 ? 1 : 2) : String(Math.round(bytes)), unit: units[unit] + (rate ? "/s" : "") }
}

function Uptime({ startedAt }: { startedAt?: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!startedAt) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [startedAt])
  const seconds = startedAt ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0
  return <span className="tabular-nums">{[Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map((part) => String(part).padStart(2, "0")).join(":")}</span>
}

function TrafficChart({ samples, running }: { samples: Sample[]; running: boolean }) {
  const maximum = Math.max(1024, ...samples.map((sample) => Math.max(sample.down, sample.up)))
  const point = (value: number, i: number) => `${600 * (i + sampleCount - samples.length) / (sampleCount - 1)},${96 - 82 * value / maximum}`
  const down = samples.map((sample, i) => point(sample.down, i)).join(" ")
  const up = samples.map((sample, i) => point(sample.up, i)).join(" ")

  return (
    <div className="traffic-graph" aria-label="最近的实时流量">
      <svg viewBox="0 0 600 100" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 16H600M0 42H600M0 69H600M0 96H600" className="chart-grid" />
        {samples.length > 1 && <polyline points={down} className="chart-down" vectorEffect="non-scaling-stroke" />}
        {samples.length > 1 && <polyline points={up} className="chart-up" vectorEffect="non-scaling-stroke" />}
      </svg>
      {samples.length < 2 && (
        <span className="traffic-empty"><AudioLines size={15} aria-hidden="true" />{running ? "正在采集流量" : "连接后显示实时流量"}</span>
      )}
    </div>
  )
}

function TrafficMetric({ down, speed, total }: { down?: boolean; speed: number; total: number }) {
  const rate = formatBytes(speed, true)
  const count = formatBytes(total)
  return (
    <GlassCard className={cn("traffic-metric", down ? "metric-down" : "metric-up")} material="tinted" tint={0.67} live>
      <div className="metric-label">
        <span className="metric-icon">{down ? <ArrowDown size={15} /> : <ArrowUp size={15} />}</span>
        {down ? "下载速率" : "上传速率"}
      </div>
      <div className="metric-value"><strong>{rate.value}</strong><span>{rate.unit}</span></div>
      <span className="metric-total">累计 {count.value} {count.unit}</span>
    </GlassCard>
  )
}

interface DashboardProps {
  status: RuntimeStatus
  profile?: Profile
  mode: Mode
  pending: null | "start" | "stop" | "change"
  ready: boolean
  art: DashboardArt
  dark: boolean
  artImage?: string
  onAppearance: () => void
  onToggle: () => void
  onMode: (mode: Mode) => void
  onProfiles: () => void
}

export function Dashboard({ status, profile, mode, pending, ready, art, dark, artImage, onAppearance, onToggle, onMode, onProfiles }: DashboardProps) {
  const { running, startedAt, platform } = status
  const samples = useTraffic(running, startedAt)
  const latest = samples.at(-1) ?? emptySample
  const interim = pending === "start" || pending === "stop"
  const stateLabel = pending === "start" ? "正在连接" : pending === "stop" ? "正在断开" : running ? "已连接" : "尚未连接"
  const description = running
    ? (platform === "ios" ? "设备流量由 VPN 隧道路由。" : status.systemProxy ? "系统代理已启用。" : "本地 HTTP / SOCKS 代理正在运行。")
    : profile ? "当前配置已就绪，可以开始连接。" : "导入 Clash 配置后即可开始连接。"
  const action = !profile && !running ? "导入配置" : running ? "断开连接" : "开始连接"

  return (
    <div className="dashboard">
      <section className="connection-hero" data-art={art} aria-labelledby="connection-state">
        <div className="hero-content">
          <div className="hero-kicker"><Shield size={15} aria-hidden="true" /> 代理连接</div>
          <h2 id="connection-state" aria-live="polite">{stateLabel}</h2>
          <p>{description}</p>
          <div className="hero-action">
            <GlassButton
              material="tinted"
              size="lg"
              className={cn("hero-button", running ? "bg-glass-control text-foreground" : "bg-glass-primary text-glass-primary-foreground")}
              onClick={!profile && !running ? onProfiles : onToggle}
              disabled={!ready || Boolean(pending) || Boolean(profile && platform === "web")}
              icon={!profile && !running ? <ArrowDownToLine /> : running ? <Unplug /> : <Power />}
              iconPosition="start"
            >
              {interim ? "请稍候" : action}
            </GlassButton>
            <span className="hero-uptime"><Clock3 size={16} aria-hidden="true" /><Uptime startedAt={running ? startedAt : undefined} /></span>
          </div>
        </div>
        <div className={cn("hero-art", art !== "strands" && "hero-art-photo")} key={art} aria-hidden="true">
          {art === "strands" && <div className="hero-ticks" />}
          <Illustration art={art} image={artImage} connected={running} surface={dark ? "dark" : "light"} />
        </div>
        <GlassButton size="md" aria-label="更换仪表效果" title="更换仪表效果" icon={<WandSparkles />}
          className="hero-art-control w-10 px-0! bg-glass-control text-foreground" material="tinted" onClick={onAppearance} />
      </section>

      <div className="dashboard-panels">
        <section className="dashboard-panel" aria-labelledby="traffic-heading">
          <header className="panel-heading">
            <div className="panel-title"><Activity size={17} aria-hidden="true" /><h2 id="traffic-heading">实时流量</h2></div>
            <span className="traffic-legend" aria-label="蓝色为下载，桃色为上传"><i /> 下载 <i /> 上传</span>
          </header>
          <div className="traffic-metrics">
            <TrafficMetric down speed={latest.down} total={latest.downloaded} />
            <TrafficMetric speed={latest.up} total={latest.uploaded} />
          </div>
          <TrafficChart samples={samples} running={running} />
        </section>

        <section className="dashboard-panel" aria-labelledby="routing-heading">
          <header className="panel-heading">
            <div className="panel-title"><GitBranch size={17} aria-hidden="true" /><h2 id="routing-heading">路由与配置</h2></div>
            {platform === "macos" && status.mixedPort && running && (
              <span className="panel-detail tabular-nums">127.0.0.1:{status.mixedPort}</span>
            )}
          </header>
          <div className="routing-content">
            <div className="mode-config" aria-busy={pending === "change"}>
              <span className="row-label">代理模式</span>
              <GlassTabs
                aria-label="代理模式"
                value={mode}
                options={modes}
                onValueChange={(value) => { if (ready && !pending && value !== mode) onMode(value) }}
                className="mode-tabs"
                highlightClassName="bg-glass-highlight"
              />
              <p>{modeDescription[mode]}</p>
            </div>
            <button type="button" className="profile-link" data-glass-host="" onClick={onProfiles}>
              <GlassLayer material="clear" tint={0.18} blur={12} live />
              <span className="profile-icon"><FileText size={17} /></span>
              <span className="profile-link-text">
                <span>当前配置</span>
                <strong>{profile?.name ?? "未选择配置"}</strong>
              </span>
              <ArrowRight size={16} className="profile-arrow" aria-hidden="true" />
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}
