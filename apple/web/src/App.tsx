import { useEffect, useLayoutEffect, useState } from "react"
import {
  Activity, CircleAlert, Command, FileText, GitBranch, LayoutGrid,
  ListChecks, ScrollText, Settings2, Ellipsis, ChevronRight, Sparkles, SlidersHorizontal,
} from "lucide-react"
import appMark from "../../../src/assets/icon.webp"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { GlassButton } from "@/components/liquid-glass/glass-button"
import { GlassLayer } from "@/components/liquid-glass/glass-layer"
import { GlassToaster, toast } from "@/components/liquid-glass/glass-toast"
import { Dashboard } from "@/Dashboard"
import { AnimatedBackground } from "@/effects/backgrounds"
import { AppearanceView } from "@/effects/AppearanceView"
import { CursorLayer } from "@/effects/cursors/CursorLayer"
import { cn } from "@/lib/utils"
import { appVersion, messageOf } from "@/runtime"
import { useWorkspace } from "@/useWorkspace"
import { ConnectionsView, LogsView, ProfilesView, ProxiesView, RulesView, SettingsView } from "@/views"

const mainPages = [
  { key: "overview", label: "概览", icon: LayoutGrid },
  { key: "proxies", label: "代理", icon: GitBranch },
  { key: "profiles", label: "配置", icon: FileText },
  { key: "connections", label: "连接", icon: Activity },
] as const

const toolPages = [
  { key: "rules", label: "规则", icon: ListChecks },
  { key: "logs", label: "日志", icon: ScrollText },
  { key: "appearance", label: "外观", icon: Sparkles },
  { key: "settings", label: "设置", icon: Settings2 },
] as const

type Page = (typeof mainPages)[number]["key"] | (typeof toolPages)[number]["key"]
type PageItem = (typeof mainPages)[number] | (typeof toolPages)[number]

function currentPage(): Page {
  const hash = window.location.hash.slice(1)
  return [...mainPages, ...toolPages].find(({ key }) => key === hash)?.key ?? "overview"
}

export function App() {
  const workspace = useWorkspace()
  const { data, activeProfile, status, pending, ready, loadError } = workspace
  const [page, setPage] = useState(currentPage)
  const [more, setMore] = useState(false)
  const [glassDraft, setGlassDraft] = useState<number>()
  const [systemDark, setSystemDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches)
  const { preferences } = data
  const glassTransparency = glassDraft ?? preferences.glassTransparency
  const { savePreferences } = workspace
  const dark = preferences.appearance === "dark" || (preferences.appearance === "system" && systemDark)
  const title = [...mainPages, ...toolPages].find(({ key }) => key === page)!.label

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
  }, [dark, glassTransparency])
  useEffect(() => {
    if (!ready || pending || glassDraft === undefined || glassDraft === preferences.glassTransparency) return
    const timer = window.setTimeout(() => {
      void savePreferences({ ...preferences, glassTransparency: glassDraft })
        .then(() => setGlassDraft((latest) => latest === glassDraft ? undefined : latest))
        .catch((error: unknown) => {
          setGlassDraft((latest) => latest === glassDraft ? undefined : latest)
          toast.error("无法保存玻璃透明度", { description: messageOf(error) })
        })
    }, 260)
    return () => window.clearTimeout(timer)
  }, [glassDraft, pending, preferences, ready, savePreferences])

  function navigate(next: Page) {
    if (page !== next) window.location.hash = next
    setMore(false)
  }

  function link({ key, label, icon: Icon }: PageItem) {
    const selected = page === key
    return (
      <a key={key} href={`#${key}`} aria-current={selected ? "page" : undefined} data-glass-host={selected ? "" : undefined}
        onClick={() => setMore(false)}>
        {selected && <GlassLayer material="clear" tint={0.22} blur={10} live swell={false} />}
        <Icon size={19} aria-hidden="true" />
        <span>{label}</span>
      </a>
    )
  }

  function report(work: Promise<unknown>) {
    void work.catch((error: unknown) => toast.error("操作失败", { description: messageOf(error) }))
  }

  const views = {
    overview: (
      <Dashboard
        status={status}
        profile={activeProfile}
        pending={pending}
        ready={ready}
        mode={preferences.mode}
        art={preferences.dashboardArt}
        dark={dark}
        artImage={preferences.dashboardArt === "strands" ? undefined : preferences.artImages[preferences.dashboardArt]}
        onAppearance={() => navigate("appearance")}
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
        onImport={workspace.importProfile}
        onRefresh={workspace.refreshProfile}
        onRefreshAll={workspace.refreshAll}
        onSelect={workspace.selectProfile}
        onDelete={workspace.deleteProfile}
      />
    ),
    proxies: <ProxiesView status={status} profile={activeProfile} />,
    connections: <ConnectionsView status={status} />,
    logs: <LogsView status={status} />,
    rules: <RulesView status={status} profile={activeProfile} />,
    appearance: <AppearanceView preferences={preferences} dark={dark} busy={!ready || Boolean(pending)}
      glassTransparency={glassTransparency} glassReady={ready} onGlassChange={setGlassDraft}
      onChange={(change) => savePreferences({ ...preferences, ...change })} />,
    settings: <SettingsView status={status} preferences={data.preferences} onSave={workspace.savePreferences} />,
  }

  return (
    <div className="app-shell" data-platform={status.platform} data-cursor={preferences.cursor}>
      <AnimatedBackground value={preferences.background} dark={dark} />
      <aside className="desktop-sidebar">
        <a className="brand" href="#overview" aria-label="Lgclash 概览">
          <img src={appMark} alt="" draggable={false} />
          <span>Lgclash</span>
        </a>
        <nav className="desktop-navigation" aria-label="主导航">
          <div className="nav-group">{mainPages.map(link)}</div>
          <div className="nav-group"><div className="nav-heading">工具</div>{toolPages.map(link)}</div>
        </nav>
        <div className="sidebar-footer">
          <span className="platform-glyph" aria-hidden="true"><Command size={15} /></span>
          <div><strong>{status.platform === "ios" ? "iOS" : status.platform === "macos" ? "macOS" : "Apple 版预览"}</strong><span>v{appVersion}</span></div>
        </div>
      </aside>

      <div className="workspace">
        <header className="app-header">
          <div className="breadcrumbs"><span>Lgclash</span><ChevronRight size={14} aria-hidden="true" /><span>{title}</span></div>
          <div className="mobile-brand"><img src={appMark} alt="" /><span>Lgclash</span></div>
          <div className="header-controls">
            <span className={cn("state-pill", status.running && "state-online")} role="status" data-glass-host="">
              <GlassLayer material="clear" tint={0.24} blur={10} live swell={false} pull={false} />
              <i aria-hidden="true" />
              {pending === "start" ? "正在连接" : pending === "stop" ? "正在断开" : status.running ? "在线" : "离线"}
            </span>
            {page !== "appearance" && (
              <GlassButton className="header-appearance w-8 px-0! bg-glass-control text-foreground" size="sm"
                material="tinted" icon={<SlidersHorizontal />} aria-label="调节玻璃透明度" title="调节玻璃透明度"
                onClick={() => navigate("appearance")} />
            )}
          </div>
        </header>
        <main className="content" key={page}>
          <div className="content-inner">
            <h1>{title}</h1>
            {(loadError || status.error) && (
              <Alert variant="destructive" className="mb-4">
                <CircleAlert aria-hidden="true" />
                <AlertTitle>{loadError ? "无法读取配置" : "代理运行状态异常"}</AlertTitle>
                <AlertDescription>{loadError || status.error}</AlertDescription>
              </Alert>
            )}
            {views[page]}
          </div>
        </main>
      </div>

      <div className="mobile-nav-container">
        {more && <nav id="tools-nav" className="mobile-tools" aria-label="代理工具" data-glass-host="">
          <GlassLayer material="clear" tint={0.31} blur={14} live swell={false} pull={false} />
          {toolPages.map(link)}
        </nav>}
        <nav className="mobile-nav" aria-label="主导航" data-glass-host="">
          <GlassLayer material="clear" tint={0.31} blur={14} live swell={false} pull={false} />
          {mainPages.map(link)}
          <button type="button" aria-expanded={more} aria-controls={more ? "tools-nav" : undefined}
            className={cn(toolPages.some(({ key }) => key === page) && "is-current")}
            onClick={() => setMore(!more)}>
            <Ellipsis size={20} aria-hidden="true" /><span>更多</span>
          </button>
        </nav>
      </div>
      <CursorLayer effect={preferences.cursor} dark={dark} />
      <GlassToaster side="top" align="end" maxVisible={3} title="通知" />
    </div>
  )
}
