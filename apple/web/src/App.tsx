import { useEffect, useLayoutEffect, useState } from "react"
import {
  Activity, CircleAlert, Command, FileText, GitBranch, LayoutGrid,
  ListChecks, ScrollText, Settings2, Ellipsis, ChevronRight, Sparkles, SlidersHorizontal,
} from "lucide-react"
import appMark from "../../../src/assets/icon.webp"
import { AppToaster } from "@/components/AppToaster"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { GlassButton } from "@/components/liquid-glass/glass-button"
import { GlassLayer } from "@/components/liquid-glass/glass-layer"
import { toast } from "@/components/liquid-glass/glass-toast"
import { Dashboard } from "@/Dashboard"
import { AnimatedBackground } from "@/effects/backgrounds"
import { usePaletteStyles } from "@/effects/palette/theme"
import { AppearanceView } from "@/effects/AppearanceView"
import { VisualEffectsProvider } from "@/effects/library/preferences"
import { AnimatedTitle, MicroEffect } from "@/effects/library/text-micro"
import { MetallicToolbarIcon } from "@/effects/library/metallic/MetallicToolbarIcon"
import { CursorLayer } from "@/effects/cursors/CursorLayer"
import { I18nProvider, useI18n } from "@/i18n"
import { cn } from "@/lib/utils"
import { appVersion, messageOf } from "@/runtime"
import { effectiveContent } from "@/profileOverrides"
import { useWorkspace } from "@/useWorkspace"
import { ConnectionsView, LogsView, ProfilesView, ProxiesView, RulesView, SettingsView } from "@/views"

const mainPages = [
  { key: "overview", label: "概览", english: "Overview", icon: LayoutGrid },
  { key: "proxies", label: "代理", english: "Proxies", icon: GitBranch },
  { key: "profiles", label: "配置", english: "Profiles", icon: FileText },
  { key: "connections", label: "连接", english: "Connections", icon: Activity },
] as const

const toolPages = [
  { key: "rules", label: "规则", english: "Rules", icon: ListChecks },
  { key: "logs", label: "日志", english: "Logs", icon: ScrollText },
  { key: "appearance", label: "外观", english: "Appearance", icon: Sparkles },
  { key: "settings", label: "设置", english: "Settings", icon: Settings2 },
] as const

type Page = (typeof mainPages)[number]["key"] | (typeof toolPages)[number]["key"]
type PageItem = (typeof mainPages)[number] | (typeof toolPages)[number]

function currentPage(): Page {
  const hash = window.location.hash.slice(1)
  return [...mainPages, ...toolPages].find(({ key }) => key === hash)?.key ?? "overview"
}

export function App() {
  const workspace = useWorkspace()
  return (
    <I18nProvider language={workspace.data.preferences.language}>
      <WorkspaceView workspace={workspace} />
    </I18nProvider>
  )
}

function WorkspaceView({ workspace }: { workspace: ReturnType<typeof useWorkspace> }) {
  const { t } = useI18n()
  const { data, activeProfile, status, pending, ready, loadError } = workspace
  const [page, setPage] = useState(currentPage)
  const [more, setMore] = useState(false)
  const [glassDraft, setGlassDraft] = useState<number>()
  const [systemDark, setSystemDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches)
  const { preferences } = data
  const routingProfile = activeProfile ? { ...activeProfile, content: effectiveContent(activeProfile) } : undefined
  const glassTransparency = glassDraft ?? preferences.glassTransparency
  const { savePreferences } = workspace
  const dark = preferences.appearance === "dark" || (preferences.appearance === "system" && systemDark)
  const pageItem = [...mainPages, ...toolPages].find(({ key }) => key === page)!
  const title = t(pageItem.label, pageItem.english)
  const { visualEffects } = preferences
  const connectionLabel = pending === "start" ? t("正在连接", "Connecting")
    : pending === "stop" ? t("正在断开", "Disconnecting")
    : status.running ? t("在线", "Online") : t("离线", "Offline")
  const feedbackStatus = status.error ? "failed" : pending === "start" || pending === "stop" ? "running" : status.running ? "done" : "pending"
  const feedbackDetail = status.tun
    ? t("流量通过 TUN 虚拟网卡接管", "Traffic is routed through the TUN interface")
    : status.running && status.mixedPort
      ? t(`混合代理监听 127.0.0.1:${status.mixedPort}`, `Mixed proxy on 127.0.0.1:${status.mixedPort}`)
      : pending === "start" || pending === "stop"
        ? t("等待内核响应", "Waiting for the proxy core")
        : t("可在概览页启动代理", "Start the proxy from Overview")
  usePaletteStyles(preferences.colors, dark)

  useEffect(() => {
    const update = () => setPage(currentPage())
    window.addEventListener("hashchange", update)
    return () => window.removeEventListener("hashchange", update)
  }, [])
  useEffect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)")
    const update = () => setSystemDark(query.matches)
    query.addEventListener("change", update)
    return () => query.removeEventListener("change", update)
  }, [])
  useLayoutEffect(() => {
    const root = document.documentElement
    root.classList.toggle("dark", dark)
    root.style.setProperty("--glass-density", String(1 - glassTransparency / 100))
    root.toggleAttribute("data-glass-transparent", glassTransparency === 100)
  }, [dark, glassTransparency])
  useEffect(() => {
    if (!ready || pending || glassDraft === undefined || glassDraft === preferences.glassTransparency) return
    const timer = window.setTimeout(() => {
      void savePreferences({ ...preferences, glassTransparency: glassDraft })
        .then(() => setGlassDraft((latest) => latest === glassDraft ? undefined : latest))
        .catch((error: unknown) => {
          setGlassDraft((latest) => latest === glassDraft ? undefined : latest)
          toast.error(t("无法保存玻璃透明度", "Could not save glass transparency"), { description: messageOf(error) })
        })
    }, 260)
    return () => window.clearTimeout(timer)
  }, [glassDraft, pending, preferences, ready, savePreferences, t])

  function navigate(next: Page) {
    if (page !== next) window.location.hash = next
    setMore(false)
  }

  function link({ key, label, english, icon: Icon }: PageItem) {
    const selected = page === key
    return (
      <a key={key} href={`#${key}`} aria-current={selected ? "page" : undefined} data-glass-host={selected ? "" : undefined}
        onClick={() => setMore(false)}>
        {selected && <GlassLayer material="clear" tint={0.22} blur={10} live swell={false} />}
        <Icon size={19} aria-hidden="true" />
        <span>{selected ? <AnimatedTitle text={t(label, english)} effect={visualEffects.navigationText} colors={preferences.colors} /> : t(label, english)}</span>
      </a>
    )
  }

  async function report(work: Promise<unknown>) {
    try {
      await work
      return true
    } catch (error) {
      toast.error(t("操作失败", "Something went wrong"), { description: messageOf(error) })
      return false
    }
  }

  const views = {
    overview: (
      <Dashboard
        status={status}
        profile={activeProfile}
        pending={pending}
        ready={ready}
        mode={preferences.mode}
        panelEffect={visualEffects.panels}
        colors={preferences.colors}
        tun={preferences.tun}
        onTunChange={(tun) => report(savePreferences({ ...preferences, tun }))}
        dark={dark}
        systemProxy={preferences.systemProxy}
        onSystemProxyChange={(systemProxy) => report(savePreferences({ ...preferences, systemProxy }))}
        onToggle={() => report(status.running ? workspace.stop() : workspace.start())}
        onMode={(mode) => report(workspace.setMode(mode))}
        onProfiles={() => navigate("profiles")}
      />
    ),
    profiles: (
      <ProfilesView
        profiles={data.profiles}
        activeId={data.activeId}
        supportsAge={status.platform !== "web"}
        controlColor={preferences.colors[0]}
        onImport={workspace.importProfile}
        onRefresh={workspace.refreshProfile}
        onRefreshAll={workspace.refreshAll}
        onSelect={workspace.selectProfile}
        onDelete={workspace.deleteProfile}
        onSaveOverrides={status.platform === "macos" ? workspace.saveOverrides : undefined}
        onPreviewOverrides={status.platform === "macos" ? workspace.previewOverrides : undefined}
      />
    ),
    proxies: <ProxiesView status={status} profile={routingProfile} />,
    connections: <ConnectionsView status={status} />,
    logs: <LogsView status={status} />,
    rules: <RulesView status={status} profile={routingProfile} />,
    appearance: <AppearanceView preferences={preferences} dark={dark} busy={!ready || Boolean(pending)}
      glassTransparency={glassTransparency} glassReady={ready} onGlassChange={setGlassDraft}
      onChange={(change) => savePreferences({ ...preferences, ...change })} />,
    settings: <SettingsView status={status} preferences={data.preferences} onSave={workspace.savePreferences} />,
  }

  return (
    <VisualEffectsProvider visualEffects={visualEffects} colors={preferences.colors} dark={dark}>
    <div className="app-shell" data-platform={status.platform} data-cursor={preferences.cursor}>
      <AnimatedBackground value={preferences.background} dark={dark} colors={preferences.colors} />
      <aside className="desktop-sidebar">
        <a className="brand" href="#overview" aria-label={t("Lgclash 概览", "Lgclash Overview")}>
          <img src={appMark} alt="" draggable={false} />
          <span>Lgclash</span>
        </a>
        <nav className="desktop-navigation" aria-label={t("主导航", "Main navigation")}>
          <div className="nav-group">{mainPages.map(link)}</div>
          <div className="nav-group"><div className="nav-heading">{t("工具", "Tools")}</div>{toolPages.map(link)}</div>
        </nav>
        <div className="sidebar-footer">
          <span className="platform-glyph" aria-hidden="true"><Command size={15} /></span>
          <div><strong>{status.platform === "ios" ? "iOS" : status.platform === "macos" ? "macOS" : t("Apple 版预览", "Apple preview")}</strong><span>v{appVersion}</span></div>
        </div>
      </aside>

      <div className="workspace">
        <header className="app-header">
          <div className="breadcrumbs"><span>Lgclash</span><ChevronRight size={14} aria-hidden="true" /><span>{title}</span></div>
          <div className="mobile-brand"><img src={appMark} alt="" /><span>Lgclash</span></div>
          <div className="header-controls">
            <MicroEffect effect={visualEffects.feedback} status={feedbackStatus} label={feedbackDetail}
              strength={status.running ? 100 : 0}>
              <span className={cn("state-pill", status.running && "state-online")} role="status" data-glass-host="">
                <GlassLayer material="clear" tint={0.24} blur={10} live swell={false} pull={false} />
                {visualEffects.feedback !== "status-mark" && visualEffects.feedback !== "slosh-gauge" && <i aria-hidden="true" />}
                {connectionLabel}
              </span>
            </MicroEffect>
            {page !== "appearance" && (
              <GlassButton className="header-appearance w-8 px-0! bg-glass-control text-foreground" size="sm"
                material="tinted" icon={page === "overview" ? <MetallicToolbarIcon color={preferences.colors[0]} dark={dark} /> : <SlidersHorizontal />} aria-label={t("调节玻璃透明度", "Adjust glass transparency")} title={t("调节玻璃透明度", "Adjust glass transparency")}
                onClick={() => navigate("appearance")} />
            )}
          </div>
        </header>
        <main className="content" key={page}>
          <div className="content-inner">
            <h1><AnimatedTitle text={title} effect={visualEffects.heading} colors={preferences.colors} /></h1>
            {(loadError || status.error) && (
              <Alert variant="destructive" className="mb-4">
                <CircleAlert aria-hidden="true" />
                <AlertTitle>{loadError ? t("无法读取配置", "Could not load profiles") : t("代理运行状态异常", "Proxy runtime error")}</AlertTitle>
                <AlertDescription>{messageOf(loadError || status.error)}</AlertDescription>
              </Alert>
            )}
            {views[page]}
          </div>
        </main>
      </div>

      <div className="mobile-nav-container">
        {more && <nav id="tools-nav" className="mobile-tools" aria-label={t("代理工具", "Proxy tools")} data-glass-host="">
          <GlassLayer material="clear" tint={0.31} blur={14} live swell={false} pull={false} />
          {toolPages.map(link)}
        </nav>}
        <nav className="mobile-nav" aria-label={t("主导航", "Main navigation")} data-glass-host="">
          <GlassLayer material="clear" tint={0.31} blur={14} live swell={false} pull={false} />
          {mainPages.map(link)}
          <button type="button" aria-expanded={more} aria-controls={more ? "tools-nav" : undefined}
            className={cn(toolPages.some(({ key }) => key === page) && "is-current")}
            onClick={() => setMore(!more)}>
            <Ellipsis size={20} aria-hidden="true" /><span>{t("更多", "More")}</span>
          </button>
        </nav>
      </div>
      <CursorLayer effect={preferences.cursor} dark={dark} colors={preferences.colors} />
      <AppToaster />
    </div>
    </VisualEffectsProvider>
  )
}
