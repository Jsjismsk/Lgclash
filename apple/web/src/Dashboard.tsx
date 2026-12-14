import { useEffect, useId, useState, type ReactNode } from "react"
import {
  Activity, ArrowDown, ArrowDownToLine, ArrowRight, ArrowUp, AudioLines, Clock3,
  FileText, GitBranch, Globe2, Power, Server, Shield, Unplug,
} from "lucide-react"
import { SystemProxyControl, TunModeControl } from "@/components/TunModeControl"
import { DashboardEffect, type DashboardEffectId } from "@/effects/library/dashboard"
import { useVisualEffects } from "@/effects/library/preferences"
import { AnimatedTitle, type TextEffectId } from "@/effects/library/text-micro"
import { Illustration } from "@/effects/illustrations/Illustration"
import { GlassCard } from "@/components/liquid-glass/glass-card"
import { GlassButton } from "@/components/liquid-glass/glass-button"
import { GlassLayer } from "@/components/liquid-glass/glass-layer"
import { GlassTabs } from "@/components/liquid-glass/glass-tabs"
import { useI18n } from "@/i18n"
import { cn } from "@/lib/utils"
import { runtime, type Mode, type Profile, type RuntimeStatus } from "@/runtime"

const modes = [
  { value: "rule", label: "规则", english: "Rule", icon: <GitBranch /> },
  { value: "global", label: "全局", english: "Global", icon: <Globe2 /> },
  { value: "direct", label: "直连", english: "Direct", icon: <ArrowRight /> },
] satisfies { value: Mode; label: string; english: string; icon: React.ReactNode }[]

const modeDescription = {
  rule: ["按照当前配置的规则为每条请求选择路由。", "Route each request using the active profile’s rules."],
  global: ["所有请求均采用 GLOBAL 策略组。", "Route all requests through the GLOBAL group."],
  direct: ["请求直接连接目标，不经过配置中的代理节点。", "Connect directly without using the profile’s proxy nodes."],
} as const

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

function formatBytes(bytes: number, rate = false, language = "zh-CN") {
  const units = ["B", "KiB", "MiB", "GiB", "TiB"]
  let unit = 0
  while (bytes >= 1024 && unit < units.length - 1) {
    bytes /= 1024
    unit++
  }
  const decimals = unit ? (bytes >= 10 ? 1 : 2) : 0
  return {
    value: new Intl.NumberFormat(language, { useGrouping: false, minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(bytes),
    unit: units[unit] + (rate ? "/s" : ""),
  }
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
  const { t } = useI18n()
  const maximum = Math.max(1024, ...samples.map((sample) => Math.max(sample.down, sample.up)))
  const point = (value: number, i: number) => `${600 * (i + sampleCount - samples.length) / (sampleCount - 1)},${96 - 82 * value / maximum}`
  const down = samples.map((sample, i) => point(sample.down, i)).join(" ")
  const up = samples.map((sample, i) => point(sample.up, i)).join(" ")

  return (
    <div className="traffic-graph" aria-label={t("最近的实时流量", "Recent live traffic")}>
      <svg viewBox="0 0 600 100" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 16H600M0 42H600M0 69H600M0 96H600" className="chart-grid" />
        {samples.length > 1 && <polyline points={down} className="chart-down" vectorEffect="non-scaling-stroke" />}
        {samples.length > 1 && <polyline points={up} className="chart-up" vectorEffect="non-scaling-stroke" />}
      </svg>
      {samples.length < 2 && (
        <span className="traffic-empty"><AudioLines size={15} aria-hidden="true" />{running ? t("正在采集流量", "Sampling traffic") : t("连接后显示实时流量", "Connect to view live traffic")}</span>
      )}
    </div>
  )
}

function TrafficMetric({ down, speed, total, effect, colors }: {
  down?: boolean; speed: number; total: number; effect: TextEffectId; colors: string[]
}) {
  const { t, language } = useI18n()
  const rate = formatBytes(speed, true, language)
  const count = formatBytes(total, false, language)
  return (
    <GlassCard className={cn("traffic-metric", down ? "metric-down" : "metric-up")} material="tinted" tint={0.67} live>
      <div className="metric-label">
        <span className="metric-icon">{down ? <ArrowDown size={15} /> : <ArrowUp size={15} />}</span>
        {down ? t("下载速率", "Download speed") : t("上传速率", "Upload speed")}
      </div>
      <div className="metric-value"><strong><AnimatedTitle text={rate.value} effect={effect} colors={colors} /></strong><span>{rate.unit}</span></div>
      <span className="metric-total">{t("累计", "Total")} {count.value} {count.unit}</span>
    </GlassCard>
  )
}

function DashboardPanel({ title, icon, children, className, detail }: {
  title: string
  icon: ReactNode
  children: ReactNode
  className?: string
  detail?: ReactNode
}) {
  const heading = useId()
  return (
    <section className={cn("dashboard-panel", className)} aria-labelledby={heading} data-glass-host="">
      <GlassLayer material="clear" tint={0.32} blur={13} live swell={false} pull={false} />
      <header className="panel-heading">
        <div className="panel-title">{icon}<h2 id={heading}>{title}</h2></div>
        {detail && <span className="dashboard-panel-detail">{detail}</span>}
      </header>
      <div className="panel-body">{children}</div>
    </section>
  )
}

interface DashboardProps {
  status: RuntimeStatus
  profile?: Profile
  mode: Mode
  panelEffect: DashboardEffectId
  pending: null | "start" | "stop" | "change"
  ready: boolean
  colors: string[]
  tun: boolean
  onTunChange: (enabled: boolean) => Promise<boolean>
  systemProxy: boolean
  onSystemProxyChange: (enabled: boolean) => Promise<boolean>
  dark: boolean
  onToggle: () => void
  onMode: (mode: Mode) => void
  onProfiles: () => void
}

export function Dashboard({
  status, profile, mode, panelEffect, pending, ready, dark, colors, tun, onTunChange,
  systemProxy, onSystemProxyChange, onToggle, onMode, onProfiles,
}: DashboardProps) {
  const { t } = useI18n()
  const { visualEffects } = useVisualEffects()
  const { running, startedAt, platform } = status
  const samples = useTraffic(running, startedAt)
  const latest = samples.at(-1) ?? emptySample
  const interim = pending === "start" || pending === "stop"
  const busy = !ready || Boolean(pending)
  const stateLabel = pending === "start" ? t("正在连接", "Connecting") : pending === "stop" ? t("正在断开", "Disconnecting") : running ? t("已连接", "Connected") : t("尚未连接", "Disconnected")
  const description = running
    ? status.tun || platform === "ios"
      ? t("设备流量由虚拟网卡接管。", "Device traffic is routed through the tunnel.")
      : status.systemProxy
        ? t("系统代理已启用。", "System proxy is enabled.")
        : t("本地 HTTP / SOCKS 代理正在运行。", "The local HTTP / SOCKS proxy is running.")
    : profile ? t("当前配置已就绪，可以开始连接。", "The active profile is ready to connect.") : t("导入 Clash 配置后即可开始连接。", "Import a Clash profile to get started.")
  const action = !profile && !running ? t("导入配置", "Import profile") : running ? t("断开连接", "Disconnect") : t("开始连接", "Connect")

  return (
    <div className="dashboard">
      <section className="connection-hero" aria-labelledby="connection-state">
        <div className="hero-content">
          <div className="hero-kicker"><Shield size={15} aria-hidden="true" /> {t("代理连接", "Proxy connection")}</div>
          <h2 id="connection-state" aria-live="polite"><AnimatedTitle text={stateLabel} effect={visualEffects.connectionText} colors={colors} /></h2>
          <p>{description}</p>
          <div className="hero-action">
            <DashboardEffect effect={visualEffects.primaryAction} color={colors[0]} dark={dark} className="hero-primary-effect">
              <GlassButton
                material="tinted"
                size="lg"
                className={cn("hero-button", running ? "bg-glass-control text-foreground" : "bg-glass-primary text-glass-primary-foreground")}
                onClick={!profile && !running ? onProfiles : onToggle}
                disabled={busy || Boolean(profile && platform === "web")}
                icon={!profile && !running ? <ArrowDownToLine /> : running ? <Unplug /> : <Power />}
                iconPosition="start"
              >
                {interim ? t("请稍候", "Please wait") : action}
              </GlassButton>
            </DashboardEffect>
            <span className="hero-uptime"><Clock3 size={16} aria-hidden="true" /><Uptime startedAt={running ? startedAt : undefined} /></span>
          </div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="hero-ticks" />
          <Illustration colors={colors} connected={running} dark={dark} />
        </div>
      </section>

      <DashboardEffect effect={panelEffect} color={colors[0]} dark={dark}>
        <div className="dashboard-panels">
          <DashboardPanel title={t("网络设置", "Network settings")} icon={<Server size={18} aria-hidden="true" />}
            detail={running && status.mixedPort ? `127.0.0.1:${status.mixedPort}` : undefined}>
            {(platform === "macos" || platform === "web") && (
              <div className="dashboard-network">
                <SystemProxyControl checked={systemProxy} active={Boolean(status.systemProxy)} running={running} color={colors[0]}
                  disabled={busy || platform === "web"} onChange={onSystemProxyChange} />
                <TunModeControl checked={tun} active={Boolean(status.tun)} running={running} color={colors[0]}
                  disabled={busy || platform === "web"} onChange={onTunChange} />
              </div>
            )}
            {platform === "ios" && (
              <p className="panel-note">{t("连接时通过系统 VPN 接管流量。", "Routes traffic through the system VPN while connected.")}</p>
            )}
          </DashboardPanel>

          <DashboardPanel title={t("代理模式", "Proxy mode")} icon={<GitBranch size={18} aria-hidden="true" />} className="proxy-mode-panel">
            <div className="mode-config" aria-busy={pending === "change"}>
              <GlassTabs
                aria-label={t("代理模式", "Proxy mode")}
                value={mode}
                options={modes.map(({ english, ...option }) => ({ ...option, label: t(option.label, english) }))}
                onValueChange={(value) => { if (!busy && value !== mode) onMode(value) }}
                className="mode-tabs"
                highlightClassName="bg-glass-highlight"
              />
              <p className="panel-note">{t(modeDescription[mode][0], modeDescription[mode][1])}</p>
            </div>
            <button type="button" className="profile-link" data-glass-host="" onClick={onProfiles}>
              <GlassLayer material="clear" tint={0.18} blur={12} live />
              <span className="profile-icon"><FileText size={16} aria-hidden="true" /></span>
              <span className="profile-link-text">
                <span>{t("当前配置", "Active profile")}</span>
                <strong>{profile?.name ?? t("未选择配置", "No profile selected")}</strong>
              </span>
              <ArrowRight size={16} className="profile-arrow" aria-hidden="true" />
            </button>
          </DashboardPanel>
        </div>
      </DashboardEffect>

      <section className="dashboard-traffic" aria-labelledby="traffic-heading">
        <header className="panel-heading">
          <div className="panel-title"><Activity size={18} aria-hidden="true" /><h2 id="traffic-heading">{t("实时流量", "Live traffic")}</h2></div>
          <span className="traffic-legend" aria-label={t("下载与上传图例", "Download and upload legend")}><i /> {t("下载", "Download")} <i /> {t("上传", "Upload")}</span>
        </header>
        <div className="dashboard-traffic-body">
          <div className="traffic-metrics">
            <TrafficMetric down speed={latest.down} total={latest.downloaded} effect={visualEffects.metricText} colors={colors} />
            <TrafficMetric speed={latest.up} total={latest.uploaded} effect={visualEffects.metricText} colors={colors} />
          </div>
          <TrafficChart samples={samples} running={running} />
        </div>
      </section>
    </div>
  )
}
