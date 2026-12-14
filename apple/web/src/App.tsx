import { useEffect, useState } from "react"
import {
  Activity, CircleAlert, Command, FileText, GitBranch, LayoutGrid,
  ListChecks, ScrollText, Settings2, Ellipsis, ChevronRight,
} from "lucide-react"
import appMark from "../../../src/assets/icon.webp"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { GlassToaster, toast } from "@/components/liquid-glass/glass-toast"
import { Dashboard } from "@/Dashboard"
import { cn } from "@/lib/utils"
import { messageOf } from "@/runtime"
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
  const title = [...mainPages, ...toolPages].find(({ key }) => key === page)!.label

  useEffect(() => {
    const update = () => setPage(currentPage())
    window.addEventListener("hashchange", update)
    return () => window.removeEventListener("hashchange", update)
  }, [])
  useEffect(() => {
    const systemTheme = window.matchMedia("(prefers-color-scheme: dark)")
    const appearance = data.preferences.appearance
    const apply = () => document.documentElement.classList.toggle("dark", appearance === "dark" || (appearance === "system" && systemTheme.matches))
    apply()
    systemTheme.addEventListener("change", apply)
    return () => systemTheme.removeEventListener("change", apply)
  }, [data.preferences.appearance])

  function navigate(next: Page) {
    if (page !== next) window.location.hash = next
    setMore(false)
  }

  function link({ key, label, icon: Icon }: PageItem) {
    return (
      <a key={key} href={`#${key}`} aria-current={page === key ? "page" : undefined} onClick={() => setMore(false)}>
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
        mode={data.preferences.mode}
        onToggle={() => report(status.running ? workspace.stop() : workspace.start())}
        onMode={(mode) => report(workspace.setMode(mode))}
        onProfiles={() => navigate("profiles")}
      />
    ),
    profiles: (
      <ProfilesView
        profiles={data.profiles}
        activeId={data.activeId}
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
    settings: <SettingsView status={status} preferences={data.preferences} onSave={workspace.savePreferences} />,
  }

  return (
    <div className="app-shell" data-platform={status.platform}>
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
          <div><strong>{status.platform === "ios" ? "iOS" : status.platform === "macos" ? "macOS" : "Apple 版预览"}</strong><span>v0.1.0</span></div>
        </div>
      </aside>

      <div className="workspace">
        <header className="app-header">
          <div className="breadcrumbs"><span>Lgclash</span><ChevronRight size={14} aria-hidden="true" /><span>{title}</span></div>
          <div className="mobile-brand"><img src={appMark} alt="" /><span>Lgclash</span></div>
          <span className={cn("state-pill", status.running && "state-online")} role="status">
            <i aria-hidden="true" />
            {pending === "start" ? "正在连接" : pending === "stop" ? "正在断开" : status.running ? "在线" : "离线"}
          </span>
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
        {more && <nav id="tools-nav" className="mobile-tools" aria-label="代理工具">{toolPages.map(link)}</nav>}
        <nav className="mobile-nav" aria-label="主导航">
          {mainPages.map(link)}
          <button type="button" aria-expanded={more} aria-controls={more ? "tools-nav" : undefined}
            className={cn(toolPages.some(({ key }) => key === page) && "is-current")}
            onClick={() => setMore(!more)}>
            <Ellipsis size={20} aria-hidden="true" /><span>更多</span>
          </button>
        </nav>
      </div>
      <GlassToaster side="top" align="end" maxVisible={3} title="通知" />
    </div>
  )
}
