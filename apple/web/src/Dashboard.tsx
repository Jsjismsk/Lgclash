import { useEffect, useId, useRef, useState, type ReactNode } from "react"
import {
  Activity, ArrowDown, ArrowDownToLine, ArrowRight, ArrowUp, AudioLines, Clock3,
  FileText, GitBranch, Globe2, Power, Server, Shield, Timer, Unplug,
} from "lucide-react"
import { SystemProxyControl, TunModeControl } from "@/components/TunModeControl"
import { AnimatedTitle } from "@/effects/library/text-micro"
import StatusMark from "@/effects/library/text-micro/upstream/StatusMark"
import Counter from "@/effects/library/traffic/Counter"
import CometDial from "@/effects/library/traffic/CometDial"
import FadeContent from "@/effects/library/dashboard/upstream/FadeContent"
import Magnet from "@/effects/library/dashboard/upstream/Magnet"
import LatticeLoader from "@/effects/backgrounds/LatticeLoader"
import { useReducedMotion } from "@/effects/backgrounds/scene"
import { useVisualEffects } from "@/effects/library/preferences"
import { OrbControl, type OrbActions } from "../../../src/routing/OrbControl"
import { Illustration } from "@/effects/illustrations/Illustration"
import { GlassCard } from "@/components/liquid-glass/glass-card"
import { GlassButton } from "@/components/liquid-glass/glass-button"
import {
  GlassDialog, GlassDialogContent, GlassDialogTitle, GlassDialogDescription, GlassDialogFooter, GlassDialogClose,
} from "@/components/liquid-glass/glass-dialog"
import { GlassLayer } from "@/components/liquid-glass/glass-layer"
import { GlassTabs } from "@/components/liquid-glass/glass-tabs"
import { useI18n } from "@/i18n"
import { cn } from "@/lib/utils"
import { runtime, type Mode, type Profile, type RuntimeStatus } from "@/runtime"
import { SessionLimits } from "../../../src/SessionLimits"
import { TrafficTimeline } from "../../../src/TrafficTimeline"
import { Button } from "@/components/ui/button"
import { useConnections } from "@/views/ConnectionsProvider"
import { appendTrafficSample, emptySample, sampleCount, type Sample } from "@/traffic"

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

const counterFormat = { useGrouping: false }

function useTraffic() {
  const { data } = useConnections()
  const [samples, setSamples] = useState<Sample[]>([])
  useEffect(() => {
    if (!data) return
    const time = performance.now()
    setSamples((items) => appendTrafficSample(items, data, time))
  }, [data])
  return samples
}

function formatBytes(bytes: number, rate = false, language = "zh-CN") {
  const units = ["B", "KiB", "MiB", "GiB", "TiB"]
  let unit = 0
  let value = Number.isFinite(bytes) ? Math.max(0, bytes) : 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  const decimals = unit ? (value >= 10 ? 1 : 2) : 0
  const text = new Intl.NumberFormat(language, { useGrouping: false, minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value)
  return { value, decimals, text, unit: units[unit] + (rate ? "/s" : "") }
}

function Uptime({ startedAt }: { startedAt?: number }) {
  const { language, t } = useI18n()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!startedAt) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [startedAt])
  const seconds = startedAt ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0
  const segments = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
  const text = segments.map((part) => String(part).padStart(2, "0")).join(":")
  return (
    <span className="dashboard-clock" role="timer" aria-label={t(`连接时长 ${text}`, `Connection time ${text}`)}>
      {segments.map((part, index) => (
        <span className="dashboard-clock-segment" aria-hidden="true" key={index}>
          {index > 0 && <span className="dashboard-clock-separator">:</span>}
          <Counter value={part} locale={language} minDigits={2} fontSize="inherit" fontWeight={500}
            textColor="currentColor" intro={false} motionBlur={false} duration={0.24} gap={0} padding={0} />
        </span>
      ))}
    </span>
  )
}

function TrafficChart({ samples, running }: { samples: Sample[]; running: boolean }) {
  const { t, language } = useI18n()
  const fillId = useId()
  const ceiling = Math.max(1024, ...samples.map((sample) => Math.max(sample.down, sample.up)))
  const peak = formatBytes(ceiling, true, language)
  const chartSeries = [
    { key: "down", color: "var(--download)" },
    { key: "up", color: "var(--upload)" },
  ] as const

  return (
    <div className="traffic-graph apple-reading-pane" aria-label={t("最近的实时流量", "Recent live traffic")}>
      <svg viewBox="0 0 600 100" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          {chartSeries.map(({ key, color }) => (
            <linearGradient id={`${fillId}-${key}`} x1="0" x2="0" y1="0" y2="1" key={key}>
              <stop stopColor={color} stopOpacity=".28" />
              <stop offset="100%" stopColor={color} stopOpacity="0" />
            </linearGradient>
          ))}
        </defs>
        <path d="M0 16H600M0 42H600M0 69H600M0 96H600" className="chart-grid" />
        {samples.length > 1 && chartSeries.map(({ key }) => {
          const positions = samples.map((sample, i) => ({
            x: 600 * (i + sampleCount - samples.length) / (sampleCount - 1),
            y: 96 - 80 * sample[key] / ceiling,
          }))
          const first = positions[0]
          const last = positions[positions.length - 1]
          const path = positions.map(({x, y}) => `${x},${y}`).join(" ")
          return (
            <g key={key}>
              <polygon points={`${first.x},96 ${path} ${last.x},96`} fill={`url(#${fillId}-${key})`} />
              <polyline points={path} className={`chart-${key}`} vectorEffect="non-scaling-stroke" />
              {last.y < 96 && <circle cx={last.x - 4} cy={last.y} r="3" className={`chart-tip-${key}`} />}
            </g>
          )
        })}
      </svg>
      {samples.length > 1 && <span className="traffic-chart-scale">{peak.text} {peak.unit}</span>}
      {samples.length < 2 && (
        <span className="traffic-empty">
          {running
            ? <LatticeLoader label={t("正在采集流量", "Sampling traffic")} showTimer={false} cellSize={3} gap={2} fontSize={11} />
            : <><AudioLines size={15} aria-hidden="true" />{t("连接后显示实时流量", "Connect to view live traffic")}</>}
        </span>
      )}
    </div>
  )
}

function TrafficMetric({ down, speed, total, share }: {
  down?: boolean; speed: number; total: number; share?: number
}) {
  const { t, language } = useI18n()
  const rate = formatBytes(speed, true, language)
  const count = formatBytes(total, false, language)
  const shareLabel = share === undefined ? undefined : down
    ? t(`下载占本次连接流量 ${share}%`, `Downloads: ${share}% of session traffic`)
    : t(`上传占本次连接流量 ${share}%`, `Uploads: ${share}% of session traffic`)

  return (
    <GlassCard className={cn("traffic-metric", down ? "metric-down" : "metric-up")} material="tinted" tint={0.67}>
      <div className="metric-readout">
        <div className="metric-label">
          <span className="metric-icon">{down ? <ArrowDown size={15} /> : <ArrowUp size={15} />}</span>
          {down ? t("下载速率", "Download speed") : t("上传速率", "Upload speed")}
        </div>
        <div className="metric-value">
          <strong><Counter value={rate.value} locale={language} decimals={rate.decimals} format={counterFormat}
            fontSize="inherit" fontWeight={650} textColor="currentColor" intro={false} duration={0.42}
            motionBlur={false} gap={0} padding={0} /></strong>
          <span>{rate.unit}</span>
        </div>
        <span className="metric-total">{t("累计", "Total")} {count.text} {count.unit}</span>
      </div>
      {share !== undefined && (
        <span className="metric-share" role="img" aria-label={shareLabel} title={shareLabel}>
          <span aria-hidden="true">
            <CometDial value={share} min={0} max={100} unit="%" size={34} sweep={292} thickness={6} disabled
              accent="var(--metric-color)" ink="var(--muted-foreground)" />
          </span>
        </span>
      )}
    </GlassCard>
  )
}

function TiltSurface({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion()
  return (
    <Magnet wrapperClassName="dashboard-tilt" innerClassName="dashboard-tilt-body"
      padding={0} maxOffset={0} tilt={4} disabled={reduced}>
      {children}
    </Magnet>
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
    <TiltSurface>
      <section className={cn("dashboard-panel", className)} aria-labelledby={heading}>
        <header className="panel-heading">
          <div className="panel-title">{icon}<h2 id={heading}>{title}</h2></div>
          {detail && <span className="dashboard-panel-detail">{detail}</span>}
        </header>
        <div className="panel-body">{children}</div>
      </section>
    </TiltSurface>
  )
}

interface DashboardProps {
  status: RuntimeStatus
  profile?: Profile
  mode: Mode
  pending: null | "start" | "stop" | "change"
  ready: boolean
  colors: string[]
  tun: boolean
  onTunChange: (enabled: boolean) => Promise<boolean>
  systemProxy: boolean
  onSystemProxyChange: (enabled: boolean) => Promise<boolean>
  dark: boolean
  localOnlyConfirmed?: boolean
  onToggle: (button: Element | null, route?: "system" | "tun" | "local") => void
  onMode: (mode: Mode) => void
  onProfiles: () => void
  onProxies: () => void
  onConnections: () => void
}

function DesktopOrb({ running, busy, mode, phase, colors, dark, actions, profile }: {
  running: boolean; busy: boolean; mode: Mode; phase: string; colors: string[]; dark: boolean; actions: OrbActions; profile?: string
}) {
  const {t}=useI18n()
  const {data}=useConnections()
  const down=data?.traffic.downloadRate ?? 0
  const up=data?.traffic.uploadRate ?? 0
  const label=modes.find(m=>m.value===mode) ?? modes[0]
  return <div className="hero-art">
    <div className="hero-ticks" aria-hidden />
    <OrbControl t={t} running={running} phase={phase} mode={t(label.label,label.english)} busy={busy}
      profile={profile} actions={actions} down={down} up={up}>
      <Illustration colors={colors} connected={running} dark={dark} down={down} up={up} busy={busy}/>
    </OrbControl>
  </div>
}

export function Dashboard({
  status, profile, mode, pending, ready, dark, colors, tun, onTunChange,
  systemProxy, onSystemProxyChange, onToggle, onMode, onProfiles, onProxies, onConnections, localOnlyConfirmed,
}: DashboardProps) {
  const { t } = useI18n()
  const reducedMotion = useReducedMotion()
  const { liveGlass } = useVisualEffects()
  const { running, startedAt, platform } = status
  const connectButton = useRef<HTMLButtonElement>(null)
  const interim = pending === "start" || pending === "stop"
  const busy = !ready || Boolean(pending)
  const [choosingRoute, setChoosingRoute] = useState(false)
  const localOnly = platform === "macos" && !(running ? status.systemProxy || status.tun : systemProxy || tun)
  const stateLabel = pending === "start" ? t("正在连接", "Connecting") : pending === "stop" ? t("正在断开", "Disconnecting")
    : !running ? t("尚未连接", "Disconnected") : localOnly ? t("仅本地代理", "Local proxy") : t("已连接", "Connected")
  const description = running
    ? status.tun || platform === "ios"
      ? t("设备流量由虚拟网卡接管。", "Device traffic is routed through the tunnel.")
      : status.systemProxy
        ? t("系统代理已启用。", "System proxy is enabled.")
        : t("系统流量未接管。可在下方开启系统代理或 TUN。", "Enable System Proxy or TUN below to route Mac traffic.")
    : status.stoppedBy==="volume" ? t("达到新增流量上限，代理已自动断开。","The proxy disconnected at the data limit.")
    : status.stoppedBy==="time" ? t("倒计时结束，代理已自动断开。","The timer expired and the proxy disconnected.")
    : !profile ? t("导入 Clash 配置后即可开始连接。", "Import a Clash profile to get started.")
    : localOnly && localOnlyConfirmed ? t("只开放本地 HTTP / SOCKS 端口。", "Only the local HTTP / SOCKS port will open.")
    : localOnly ? t("连接时选择系统代理、TUN 或仅本地端口。", "Choose System Proxy, TUN or a local port when connecting.")
    : t("当前配置已就绪，可以开始连接。", "The active profile is ready to connect.")
  const action = !profile && !running ? t("导入配置", "Import profile") : running ? t("断开连接", "Disconnect") : t("开始连接", "Connect")

  const profileControl = (
    <button type="button" className="profile-link" data-glass-host="" onClick={onProfiles}>
      <GlassLayer material="clear" tint={0.18} blur={12} live={liveGlass} />
      <span className="profile-icon"><FileText size={16} aria-hidden="true" /></span>
      <span className="profile-link-text">
        <span>{t("当前配置", "Active profile")}</span>
        <strong>{profile?.name ?? t("未选择配置", "No profile selected")}</strong>
      </span>
      <ArrowRight size={16} className="profile-arrow" aria-hidden="true" />
    </button>
  )
  const routingHint = <p className="panel-note">{t(modeDescription[mode][0], modeDescription[mode][1])}</p>

  return (
    <div className="dashboard">
      <section className="connection-hero" aria-labelledby="connection-state">
        <div className="hero-content">
          <div className="hero-kicker"><Shield size={15} aria-hidden="true" /> {t("代理连接", "Proxy connection")}</div>
          <h2 id="connection-state" aria-live="polite"><AnimatedTitle text={stateLabel} effect="depth-text" colors={colors} /></h2>
          <p>{description}</p>
          <div className="hero-action">
            <GlassButton
              ref={connectButton}
              aria-busy={interim}
              material="tinted"
              size="lg"
              className={cn("hero-button text-foreground", running ? "bg-glass-control" : "apple-glass-button-primary")}
              onClick={() => {
                if (!profile && !running) onProfiles()
                else if (localOnly && !running && !localOnlyConfirmed) setChoosingRoute(true)
                else onToggle(connectButton.current)
              }}
              disabled={busy || Boolean(profile && platform === "web")}
              icon={interim
                ? <span aria-hidden="true" className="hero-pending-mark"><StatusMark status="running" size={17} color="currentColor" /></span>
                : !profile && !running ? <ArrowDownToLine /> : running ? <Unplug /> : <Power />}
              iconPosition="start"
            >
              {interim ? stateLabel : action}
            </GlassButton>
            {running && platform==="macos" && <SessionLimits t={t} key={startedAt} call={runtime.sessionLimits}>
              {armed=><GlassButton type="button" size="md" material="tinted" className="apple-glass-button"
                icon={<Timer aria-hidden className={armed?"limit-active":undefined}/>} iconPosition="start">
                {armed?t("断开计划","Limits active"):t("自动断开","Auto disconnect")}
              </GlassButton>}
            </SessionLimits>}
            <span className="hero-uptime"><Clock3 size={16} aria-hidden="true" /><Uptime startedAt={running ? startedAt : undefined} /></span>
          </div>
        </div>
        <DesktopOrb running={running} busy={interim} phase={stateLabel} profile={profile?.name} mode={mode} colors={colors} dark={dark}
          actions={{ profiles:onProfiles,proxies:onProxies,requests:onConnections }}/>
      </section>

      <GlassDialog open={choosingRoute} onOpenChange={setChoosingRoute}>
        <GlassDialogContent blur={24} tint={0.88}
          className="before:pointer-events-none before:absolute before:inset-0 before:-z-1 before:rounded-[inherit] before:backdrop-blur-md">
          <GlassDialogTitle>{t("如何接管流量？", "How should traffic be routed?")}</GlassDialogTitle>
          <GlassDialogDescription>
            {status.tunConflict
              ? t("检测到其他代理的虚拟网卡。使用 TUN 前，请先关闭另一款代理的 TUN。系统代理适合浏览器等应用，仅本地端口需手动配置。",
                "Another tunnel is active. Turn it off before using TUN. System Proxy works with browsers. A local port requires manual setup.")
              : t("系统代理适合浏览器等应用。TUN 接管设备流量，首次使用需授权安装服务。仅本地端口需在应用内手动配置。",
                "System Proxy works with browsers. TUN routes device traffic after a one-time service installation. A local port requires manual setup.")}
          </GlassDialogDescription>
          <GlassDialogFooter stack>
            <GlassDialogClose onClick={() => onToggle(connectButton.current, "local")}>{t("仅开放本地端口", "Local Port Only")}</GlassDialogClose>
            <GlassDialogClose disabled={status.tunConflict} onClick={() => onToggle(connectButton.current, "tun")}>{t("使用 TUN", "Use TUN")}</GlassDialogClose>
            <GlassDialogClose variant="solid" className="bg-glass-primary! text-glass-primary-foreground!" onClick={() => onToggle(connectButton.current, "system")}>
              {t("使用系统代理", "Use System Proxy")}
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>

      <div className="dashboard-panels">
        <DashboardPanel title={t("网络设置", "Network settings")} icon={<Server size={18} aria-hidden="true" />}
          detail={running && status.mixedPort ? `127.0.0.1:${status.mixedPort}` : undefined}>
          {(platform === "macos" || platform === "web") && (
            <div className="dashboard-network">
              <SystemProxyControl checked={systemProxy} active={Boolean(status.systemProxy)} running={running} color={colors[0]}
                disabled={busy || platform === "web"} onChange={onSystemProxyChange} />
              <TunModeControl checked={tun} service={status.tunService} conflict={status.tunConflict} active={Boolean(status.tun)} running={running} color={colors[0]}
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
            {reducedMotion ? routingHint : (
              <FadeContent key={mode} effect="fade" trigger="mount" duration={0.32} initialOpacity={0.3}>
                {routingHint}
              </FadeContent>
            )}
          </div>
          {profileControl}
        </DashboardPanel>
      </div>
    </div>
  )
}

// Keep the SVG and its rolling window alive across routes. Animated counters
// and the rest of the dashboard only run while the overview is visible.
export function DashboardTraffic({ running, visible, timeline }: { running: boolean; visible: boolean; timeline: boolean }) {
  const { t } = useI18n()
  const samples = useTraffic()
  const latest = samples.at(-1) ?? emptySample
  const sessionBytes = latest.downloaded + latest.uploaded
  const downloadShare = sessionBytes > 0 ? Math.round(latest.downloaded / sessionBytes * 100) : undefined
  return (
    <div className="content-inner mt-[18px] max-[650px]:mt-4" hidden={!visible}>
      <section className="dashboard-traffic" aria-labelledby="traffic-heading">
        <header className="panel-heading">
          <div className="panel-title"><Activity size={18} aria-hidden="true" /><h2 id="traffic-heading">{t("实时流量", "Live traffic")}</h2></div>
          {timeline && running && visible && <TrafficTimeline t={t} call={runtime.trafficWindow}>
            <Button type="button" size="sm" variant="outline" className="timeline-toggle">{t("流量时间轴","Traffic timeline")}</Button>
          </TrafficTimeline>}
          <span className="traffic-legend" aria-label={t("下载与上传图例", "Download and upload legend")}><i /> {t("下载", "Download")} <i /> {t("上传", "Upload")}</span>
        </header>
        <div className="dashboard-traffic-body">
          {visible && <div className="traffic-metrics">
            <TiltSurface>
              <TrafficMetric down speed={latest.down} total={latest.downloaded} share={downloadShare} />
            </TiltSurface>
            <TiltSurface>
              <TrafficMetric speed={latest.up} total={latest.uploaded} share={downloadShare === undefined ? undefined : 100 - downloadShare} />
            </TiltSurface>
          </div>}
          <TrafficChart samples={samples} running={running} />
        </div>
      </section>
    </div>
  )
}
