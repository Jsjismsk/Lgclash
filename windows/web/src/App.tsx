import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import {
  Activity, CircleAlert, Command, FileText, GitBranch, LayoutGrid, Monitor,
  ListChecks, ScrollText, Settings2, Ellipsis, ChevronRight, Sparkles, SlidersHorizontal,
} from "lucide-react"
import { AppToaster } from "@/components/AppToaster"
import { TunServiceDialog } from "@/components/TunModeControl"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { GlassButton } from "@/components/liquid-glass/glass-button"
import { GlassLayer } from "@/components/liquid-glass/glass-layer"
import { toast } from "@/components/liquid-glass/glass-toast"
import { Dashboard, DashboardTraffic } from "@/Dashboard"
import { ConnectionsProvider } from "@/views/ConnectionsProvider"
import { DashboardEffect } from "@/effects/library/dashboard"
import { AnimatedBackground } from "@/effects/backgrounds"
import { usePaletteStyles } from "@/effects/palette/theme"
import { useAppFont } from "@/fonts"
import { AppearanceView } from "@/effects/AppearanceView"
import { useGraphics, VisualEffectsProvider } from "@/effects/library/preferences"
import { useReducedMotion } from "@/effects/backgrounds/scene"
import { warmActionSweep } from "@/effects/actionSweep"
import { AnimatedTitle, MicroEffect } from "@/effects/library/text-micro"
import {
  BreadcrumbLabel, CompactTools, ConnectionCheck, ConnectionFlap, ProfileCount,
  RouteHeading, useSidebarProximity,
} from "@/effects/library/shell"
import { MetallicBrandIcon } from "@/effects/library/metallic/MetallicBrandIcon"
import { CursorLayer } from "@/effects/cursors/CursorLayer"
import { I18nProvider, useI18n } from "@/i18n"
import { cn } from "@/lib/utils"
import { appVersion, isDesktop, messageOf } from "@/runtime"
import { effectiveContent } from "@/profileOverrides"
import { TunServiceError, useWorkspace } from "@/useWorkspace"
import { useAppUpdates } from "@/useAppUpdates"
import { useWindowResizing } from "@/effects/windowSizing"
import { WindowControls } from "@/WindowControls"
import { PerformanceMonitor } from "@/PerformanceMonitor"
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
  const [choosingRoute, setChoosingRoute] = useState(false)
  const [more, setMore] = useState(false)
  const desktopNav = useSidebarProximity()
  const content = useRef<HTMLElement>(null)
  useLayoutEffect(() => { content.current?.scrollTo(0, 0) }, [page])
  const moreButton = useRef<HTMLButtonElement>(null)
  const mobileTools = useRef<HTMLDivElement>(null)
  const [glassDraft, setGlassDraft] = useState<number>()
  const [systemDark, setSystemDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches)
  const { preferences } = data
  const updates = useAppUpdates(ready && status.platform === "windows", preferences.automaticUpdates)
  const routingProfile = useMemo(() => activeProfile
    ? { ...activeProfile, content: effectiveContent(activeProfile) } : undefined, [activeProfile])
  const glassTransparency = glassDraft ?? preferences.glassTransparency
  const { graphics, support } = useGraphics(status.platform === "ios" ? "on" : preferences.graphicsAcceleration, ready)
  const reduced = useReducedMotion()
  const animate = graphics !== "static" && !reduced
  const resizing = useWindowResizing()
  useEffect(() => animate ? warmActionSweep() : undefined, [animate])
  const { savePreferences } = workspace
  const dark = preferences.appearance === "dark" || (preferences.appearance === "system" && systemDark)
  const pageItem = [...mainPages, ...toolPages].find(({ key }) => key === page)!
  const title = t(pageItem.label, pageItem.english)
  const connectionLabel = pending === "start" ? t("正在连接", "Connecting")
    : pending === "stop" ? t("正在断开", "Disconnecting")
    : status.running && isDesktop(status.platform) && !status.tun && !status.systemProxy ? t("仅本地", "Local")
    : status.running ? t("在线", "Online") : t("离线", "Offline")
  const feedbackStatus = status.error ? "failed" : pending === "start" || pending === "stop" ? "running" : status.running ? "done" : "pending"
  usePaletteStyles(preferences.colors, dark)
  useAppFont(preferences.font)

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
    if (page !== next) {
      setPage(next)
      window.location.hash = next
    }
    setMore(false)
  }

  useLayoutEffect(() => {
    if (more) mobileTools.current?.querySelector("a")?.focus({ preventScroll: true })
  }, [more])

  function closeTools() {
    setMore(false)
    moreButton.current?.focus({ preventScroll: true })
  }

  function link({ key, label, english, icon: Icon }: PageItem, showProfileCount = false) {
    const selected = page === key
    return (
      <a key={key} className="shell-nav-link" href={`#${key}`} aria-current={selected ? "page" : undefined}
        data-glass-host={selected ? "" : undefined} onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
          event.preventDefault()
          navigate(key)
        }}>
        {selected && <GlassLayer material="clear" tint={0.22} blur={10} swell={false} />}
        <span className="shell-nav-copy">
          <Icon size={19} aria-hidden="true" />
          <span>{selected ? <AnimatedTitle text={t(label, english)} effect="decrypted-text" colors={preferences.colors} /> : t(label, english)}</span>
        </span>
        {showProfileCount && key === "profiles" && <ProfileCount count={data.profiles.length} />}
      </a>
    )
  }

  async function report(work: Promise<unknown>) {
    try {
      await work
      return true
    } catch (error) {
      const title = error instanceof TunServiceError ? t("未能启用 TUN", "TUN was not enabled") : t("操作失败", "Something went wrong")
      toast.error(title, { description: messageOf(error) })
      return false
    }
  }

  // The tray uses the same first-connection choices and transaction guard as the dashboard.
  function toggleConnection(button: Element | null, route?: "system" | "tun" | "local") {
    if (!ready || pending) return
    if (status.running) return void report(workspace.stop())
    if (!activeProfile) return navigate("profiles")
    if (!route && isDesktop(status.platform) && !preferences.systemProxy && !preferences.tun && !preferences.localOnlyConfirmed) {
      navigate("overview")
      setChoosingRoute(true)
      return
    }
    void report(workspace.start(button, route))
  }

  useEffect(() => {
    if (status.platform !== "windows") return
    const toggle = () => toggleConnection(null)
    window.addEventListener("lgclash-toggle", toggle)
    return () => window.removeEventListener("lgclash-toggle", toggle)
  }, [status.platform, toggleConnection])

  const views = {
    overview: (
      <Dashboard
        status={status}
        profile={routingProfile}
        pending={pending}
        ready={ready}
        mode={preferences.mode}
        colors={preferences.colors}
        tun={preferences.tun}
        onTunChange={(tun) => report(savePreferences({ ...preferences, tun }))}
        dark={dark}
        systemProxy={preferences.systemProxy}
        onSystemProxyChange={(systemProxy) => report(savePreferences({ ...preferences, systemProxy }))}
        localOnlyConfirmed={preferences.localOnlyConfirmed}
        choosingRoute={choosingRoute}
        onChoosingRoute={setChoosingRoute}
        onToggle={toggleConnection}
        onMode={(mode) => report(workspace.setMode(mode))}
        onProfiles={() => navigate("profiles")}
        onProxies={() => navigate("proxies")}
      />
    ),
    profiles: (
      <ProfilesView
        profiles={data.profiles}
        activeId={data.activeId}
        supportsAge={status.platform === "macos" || status.platform === "ios"}
        controlColor={preferences.colors[0]}
        onImport={workspace.importProfile}
        onRefresh={workspace.refreshProfile}
        onRefreshAll={workspace.refreshAll}
        onSelect={workspace.selectProfile}
        onDelete={workspace.deleteProfile}
        onSaveOverrides={isDesktop(status.platform) ? workspace.saveOverrides : undefined}
        onPreviewOverrides={isDesktop(status.platform) ? workspace.previewOverrides : undefined}
      />
    ),
    proxies: <ProxiesView status={status} profile={routingProfile} mode={preferences.mode}
      busy={!!pending} onFailover={workspace.setFailoverGroup} />,
    connections: <ConnectionsView status={status} />,
    logs: <LogsView status={status} />,
    rules: <RulesView status={status} profile={routingProfile} />,
    appearance: <AppearanceView preferences={preferences} dark={dark} busy={!ready || Boolean(pending)}
      glassTransparency={glassTransparency} glassReady={ready} onGlassChange={setGlassDraft}
      onChange={(change) => savePreferences({ ...preferences, ...change })} />,
    settings: <SettingsView status={status} preferences={data.preferences} onSave={workspace.savePreferences}
      updates={updates} onManageTun={workspace.manageTunService} />,
  }

  return (
    <VisualEffectsProvider colors={preferences.colors} dark={dark} graphics={graphics} support={support}>
    <div className="app-shell" data-platform={status.platform} data-cursor={preferences.cursor} data-graphics={graphics}
      data-resizing={resizing || undefined}>
      <AnimatedBackground value={preferences.background} dark={dark} colors={preferences.colors} />
      <aside className="desktop-sidebar">
        <a className="brand" href="#overview" aria-label={t("Lgclash 概览", "Lgclash Overview")}>
          <MetallicBrandIcon color={preferences.colors[0]} dark={dark} />
          <span><AnimatedTitle text="Lgclash" effect="shiny-text" colors={preferences.colors} /></span>
        </a>
        <nav ref={desktopNav} className="desktop-navigation" aria-label={t("主导航", "Main navigation")}>
          <div className="nav-group">{mainPages.map((item) => link(item, true))}</div>
          <div className="nav-group"><div className="nav-heading">{t("工具", "Tools")}</div>{toolPages.map((item) => link(item))}</div>
        </nav>
        <div className="sidebar-footer">
          <span className="platform-glyph" aria-hidden="true">{status.platform === "windows" ? <Monitor size={15} /> : <Command size={15} />}</span>
          <div><strong>{status.platform === "windows" ? "Windows" : t("Windows 预览", "Windows preview")}</strong><span>v{appVersion}</span></div>
        </div>
      </aside>

      <div className="workspace">
        <header className="app-header">
          <div className="breadcrumbs"><span>Lgclash</span><ChevronRight size={14} aria-hidden="true" /><BreadcrumbLabel title={title} /></div>
          <a className="mobile-brand" href="#overview" aria-label={t("Lgclash 概览", "Lgclash Overview")} onClick={() => setMore(false)}>
            <MetallicBrandIcon color={preferences.colors[0]} dark={dark} />
            <span>Lgclash</span>
          </a>
          <div className="header-controls">
            <MicroEffect effect={feedbackStatus === "done" ? "none" : "status-mark"} status={feedbackStatus}>
              <span className={cn("state-pill", status.running && "state-online")} role="status" data-glass-host="">
                <GlassLayer material="clear" tint={0.24} blur={10} swell={false} pull={false} />
                {feedbackStatus === "done" && <ConnectionCheck />}
                <ConnectionFlap text={connectionLabel} />
              </span>
            </MicroEffect>
            {status.platform === "windows" && <PerformanceMonitor />}
            {page !== "appearance" && (
              <GlassButton className="header-appearance w-8 px-0! bg-glass-control text-foreground" size="sm"
                material="tinted" icon={<SlidersHorizontal />} pull={false}
                title={t("外观和玻璃透明度", "Appearance and glass transparency")}
                aria-label={t("调节玻璃透明度", "Adjust glass transparency")}
                onClick={() => navigate("appearance")} />
            )}
          </div>
          {status.platform === "windows" && <WindowControls />}
        </header>
        <main className="content" ref={content}>
          <ConnectionsProvider status={status} details={page === "connections"}>
            <div className="content-inner" key={page}>
              <RouteHeading title={title} />
              {(loadError || status.error) && (
                <DashboardEffect effect="electric-border" color={preferences.colors[0]} dark={dark} className="mb-4">
                  <Alert variant="destructive">
                    <CircleAlert aria-hidden="true" />
                    <AlertTitle>
                      <AnimatedTitle text={loadError ? t("无法读取配置", "Could not load profiles") : t("代理运行状态异常", "Proxy runtime error")}
                        effect="glitch-text" colors={preferences.colors} />
                    </AlertTitle>
                    <AlertDescription>{messageOf(loadError || status.error)}</AlertDescription>
                  </Alert>
                </DashboardEffect>
              )}
              {views[page]}
            </div>
            <DashboardTraffic key={status.running ? status.startedAt ?? "connected" : "offline"}
              running={status.running} visible={page === "overview"} />
          </ConnectionsProvider>
        </main>
      </div>

      <div className="mobile-nav-container">
        {more && (
          <div id="tools-nav" ref={mobileTools} className="mobile-tools shell-mobile-tools" data-glass-host=""
            onKeyDown={(event) => { if (event.key === "Escape") closeTools() }}>
            <GlassLayer material="clear" tint={0.31} blur={14} swell={false} pull={false} />
            <CompactTools label={t("代理工具", "Proxy tools")} active={page} onSelect={closeTools}
              tools={toolPages.map(({ key, label, english, icon: Icon }) => ({
                value: key,
                label: t(label, english),
                href: `#${key}`,
                icon: <Icon size={16} />,
              }))} />
          </div>
        )}
        <nav className="mobile-nav" aria-label={t("主导航", "Main navigation")} data-glass-host="">
          <GlassLayer material="clear" tint={0.31} blur={14} swell={false} pull={false} />
          {mainPages.map((item) => link(item))}
          <button ref={moreButton} type="button" aria-expanded={more} aria-controls={more ? "tools-nav" : undefined}
            className={cn(toolPages.some(({ key }) => key === page) && "is-current")}
            onClick={() => setMore(!more)}>
            <Ellipsis size={20} aria-hidden="true" /><span>{t("更多", "More")}</span>
          </button>
        </nav>
      </div>
      <CursorLayer effect={preferences.cursor} dark={dark} colors={preferences.colors} />
      <AppToaster />
      <TunServiceDialog />
    </div>
    </VisualEffectsProvider>
  )
}
