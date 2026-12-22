import { useEffect, useLayoutEffect, useRef, useState } from "react"
import {
  Activity, CircleAlert, Command, FileText, GitBranch, LayoutGrid,
  ListChecks, ScrollText, Settings2, Ellipsis, ChevronRight, Sparkles, SlidersHorizontal,
} from "lucide-react"
import { AppToaster } from "@/components/AppToaster"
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
import {useDaylight} from "../../../src/experience/useDaylight"
import { CommandPalette,openCommands } from "../../../src/experience/CommandPalette"
import { Search as SearchFeatures } from "lucide-react"
import { useStyleRoot } from "../../../src/experience/preferencesReact";
import { useMotionSurface } from "../../../src/experience/Studio";
import { AppearanceView } from "@/effects/AppearanceView"
import { useGraphics, VisualEffectsProvider } from "@/effects/library/preferences"
import { useReducedMotion } from "@/effects/backgrounds/scene"
import { enableActionSweep } from "@/effects/actionSweep"
import { AnimatedTitle, MicroEffect } from "@/effects/library/text-micro"
import {
  BreadcrumbLabel, CompactTools, ConnectionCheck, ConnectionFlap, ProfileCount,
  RouteHeading, useSidebarProximity,
} from "@/effects/library/shell"
import { MetallicBrandIcon } from "@/effects/library/metallic/MetallicBrandIcon"
import { CursorLayer } from "@/effects/cursors/CursorLayer"
import { I18nProvider, useI18n } from "@/i18n"
import { cn } from "@/lib/utils"
import { appVersion, messageOf } from "@/runtime"
import { removeStalePaths } from "../../../src/routing/chainLibrary"
import { effectiveContent } from "@/profileOverrides"
import { useWindowChrome } from "./windowChrome"
import { TunServiceError, useWorkspace } from "@/useWorkspace"
import { useAppUpdates } from "@/useAppUpdates"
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
  const profileIds=ready&&!loadError ? JSON.stringify(data.profiles.map(p=>p.id)) : undefined
  useEffect(()=>{if(profileIds)removeStalePaths(JSON.parse(profileIds))},[profileIds])
  useWindowChrome(status.platform==="macos")
  const [page, setPage] = useState(currentPage)
  const [more, setMore] = useState(false)
  useMotionSurface()
  useStyleRoot()
  const desktopNav = useSidebarProximity()
  const content = useRef<HTMLElement>(null)
  useLayoutEffect(() => { content.current?.scrollTo(0, 0) }, [page])
  const moreButton = useRef<HTMLButtonElement>(null)
  const mobileTools = useRef<HTMLDivElement>(null)
  const [glassDraft, setGlassDraft] = useState<number>()
  const [systemDark, setSystemDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches)
  const { preferences } = data
  const updates = useAppUpdates(ready && status.platform === "macos", preferences.automaticUpdates)
  const routingProfile = activeProfile ? { ...activeProfile, content: effectiveContent(activeProfile) } : undefined
  const glassTransparency = glassDraft ?? preferences.glassTransparency
  const { graphics, support } = useGraphics(status.platform === "ios" ? "on" : preferences.graphicsAcceleration, ready)
  const reduced = useReducedMotion()
  const animate = graphics !== "static" && !reduced
  const liveGlass = graphics === "full" && !reduced && preferences.background !== "solid" && glassTransparency < 100
  useEffect(() => animate ? enableActionSweep() : undefined, [animate])
  const { savePreferences } = workspace
  const activeAppearance=useDaylight()??preferences.appearance
  const dark = activeAppearance === "dark" || (activeAppearance === "system" && systemDark)
  const pageItem = [...mainPages, ...toolPages].find(({ key }) => key === page)!
  const title = t(pageItem.label, pageItem.english)
  const connectionLabel = pending === "start" ? t("正在连接", "Connecting")
    : pending === "stop" ? t("正在断开", "Disconnecting")
    : status.running && status.platform === "macos" && !status.tun && !status.systemProxy ? t("仅本地", "Local")
    : status.running ? t("在线", "Online") : t("离线", "Offline")
  const feedbackStatus = status.error ? "failed" : pending === "start" || pending === "stop" ? "running" : status.running ? "done" : "pending"
  usePaletteStyles(preferences.colors, preferences.roles, dark)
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
    if (page !== next) window.location.hash = next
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
        data-glass-host={selected ? "" : undefined} onClick={() => setMore(false)}>
        {selected && <GlassLayer material="clear" tint={0.22} blur={10} live={liveGlass} swell={false} pull={false} disabled={graphics==="static"} />}
        <span className="shell-nav-copy">
          <Icon className="nav-symbol" size={19} aria-hidden="true" />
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

  const views = {
    overview: (
      <Dashboard
        status={status}
        profile={activeProfile}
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
        onToggle={(button, route) => report(status.running ? workspace.stop() : workspace.start(button, route))}
        onMode={(mode) => report(workspace.setMode(mode))}
        onProfiles={() => navigate("profiles")}
        onProxies={() => navigate("proxies")}
        onConnections={() => navigate("connections")}
      />
    ),
    profiles: (
      <ProfilesView
        profiles={data.profiles}
        activeId={data.activeId}
        supportsAge={status.platform !== "web"}
        controlColor={preferences.colors[0]}
        onImport={workspace.importProfile}
        onOrganize={workspace.organizeProfile}
        onRefresh={workspace.refreshProfile}
        onChangeLink={workspace.changeSubscription}
        session={status.platform==="macos"?status:undefined}
        onRefreshAll={workspace.refreshAll}
        onSelect={workspace.selectProfile}
        onDelete={workspace.deleteProfile}
        onSaveOverrides={status.platform === "macos" ? workspace.saveOverrides : undefined}
        onPreviewOverrides={status.platform === "macos" ? workspace.previewOverrides : undefined}
      />
    ),
    proxies: <ProxiesView status={status} profile={routingProfile} mode={preferences.mode}
      busy={!!pending} onFailover={workspace.setFailoverGroup} onFavorite={workspace.favoriteNode} />,
    connections: <ConnectionsView key={status.running ? status.startedAt ?? "live" : "off"} status={status} />,
    logs: <LogsView status={status} />,
    rules: <RulesView status={status} profile={routingProfile} />,
    appearance: <AppearanceView preferences={preferences} dark={dark} busy={!ready || Boolean(pending)}
      glassTransparency={glassTransparency} glassReady={ready} onGlassChange={setGlassDraft}
      onChange={(change) => savePreferences({ ...preferences, ...change })} />,
    settings: <SettingsView hasProfile={!!activeProfile} status={status} preferences={data.preferences} onSave={workspace.savePreferences}
      updates={updates} onManageTun={workspace.manageTunService} />,
  }

  return (
    <VisualEffectsProvider colors={preferences.colors} dark={dark} graphics={graphics} support={support} liveGlass={liveGlass}>
    <div className="app-shell" data-platform={status.platform} data-cursor={preferences.cursor} data-graphics={graphics}>
      <CommandPalette system="mac" hasProfile={!!activeProfile} t={t} navigate={target=>{
        const destinations={home:"overview",proxy:"proxies",requests:"connections",profiles:"profiles",theme:"appearance",rules:"rules",settings:"settings",logs:"logs"} as const
        navigate(destinations[target as keyof typeof destinations]??"settings")
      }}/>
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
          <span className="platform-glyph" aria-hidden="true"><Command size={15} /></span>
          <div><strong>{status.platform === "ios" ? "iOS" : status.platform === "macos" ? "macOS" : t("Apple 版预览", "Apple preview")}</strong><span>v{appVersion}</span></div>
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
            <GlassButton type="button" size="sm" material="tinted" className="header-appearance w-8 px-0! bg-glass-control text-foreground"
              icon={<SearchFeatures/>} onClick={openCommands} title="⌘ K" aria-label={t("快速前往","Quick open")}/>
            <MicroEffect effect={feedbackStatus === "done" ? "none" : "status-mark"} status={feedbackStatus}>
              <span className={cn("state-pill", status.running && "state-online")} role="status" data-glass-host="">
                <GlassLayer material="clear" tint={0.24} blur={10} live={liveGlass} swell={false} pull={false} />
                {feedbackStatus === "done" && <ConnectionCheck />}
                <ConnectionFlap text={connectionLabel} />
              </span>
            </MicroEffect>
            {page !== "appearance" && (
              <GlassButton className="header-appearance w-8 px-0! bg-glass-control text-foreground" size="sm"
                material="tinted" icon={<SlidersHorizontal />} pull={false}
                title={t("外观和玻璃透明度", "Appearance and glass transparency")}
                aria-label={t("调节玻璃透明度", "Adjust glass transparency")}
                onClick={() => navigate("appearance")} />
            )}
          </div>
        </header>
        <main className="content" ref={content} data-glass-skip={liveGlass && page==="overview" ? undefined : ""}>
          <ConnectionsProvider status={status}>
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
              running={status.running} visible={page === "overview"} timeline={status.platform === "macos"} />
          </ConnectionsProvider>
        </main>
      </div>

      <div className="mobile-nav-container">
        {more && (
          <div id="tools-nav" ref={mobileTools} className="mobile-tools shell-mobile-tools" data-glass-host=""
            onKeyDown={(event) => { if (event.key === "Escape") closeTools() }}>
            <GlassLayer material="clear" tint={0.31} blur={14} live={liveGlass} swell={false} pull={false} />
            <CompactTools label={t("代理工具", "Proxy tools")} active={page} onSelect={closeTools}
              tools={toolPages.map(({ key, label, english, icon: Icon }) => ({
                value: key,
                label: t(label, english),
                href: `#${key}`,
                icon: <Icon className="nav-symbol" size={16} />,
              }))} />
          </div>
        )}
        <nav className="mobile-nav" aria-label={t("主导航", "Main navigation")} data-glass-host="">
          <GlassLayer material="clear" tint={0.31} blur={14} live={liveGlass} swell={false} pull={false} />
          {mainPages.map((item) => link(item))}
          <button ref={moreButton} type="button" aria-expanded={more} aria-controls={more ? "tools-nav" : undefined}
            className={cn(toolPages.some(({ key }) => key === page) && "is-current")}
            onClick={() => setMore(!more)}>
            <Ellipsis className="nav-symbol" size={20} aria-hidden="true" /><span>{t("更多", "More")}</span>
          </button>
        </nav>
      </div>
      <CursorLayer effect={preferences.cursor} dark={dark} colors={preferences.colors} roles={preferences.roles} />
      <AppToaster />
    </div>
    </VisualEffectsProvider>
  )
}
