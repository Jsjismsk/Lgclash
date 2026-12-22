import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FileSliders, House, Settings2, Waypoints } from "lucide-react";
import AnimatedContent from "@/components/AnimatedContent";
import { AdaptiveTabs } from "./theme/AdaptiveTabs";
import { GlassCard, setGlassTempo } from "@/components/liquid-glass";
import { Home as HomeScreen } from "@/Home";
import { Profiles, AddProfile, ProfileSource } from "@/Profiles";
import { ProfileOverridePanel } from "@/ProfileOverridePanel";
import { Proxies } from "@/Nodes";
import { Settings, type SettingKey } from "@/Settings";
import { useDelayTest } from "@/delay";
import { nativeMessage, t, useLocale } from "@/locale";
import { android, intervals, request, useProxy } from "@/proxy";
import {CommandPalette} from "./experience/CommandPalette";
import { useStyleRoot } from "./experience/preferencesReact";
import { useMotionSurface, pageMotion } from "./experience/Studio";
import { useAppUpdates } from "@/appUpdates";

setGlassTempo("quick");

const pages = () => [
  { value: "home", title: t("主页", "Home"), Icon: House },
  { value: "proxy", title: t("代理", "Proxies"), Icon: Waypoints },
  { value: "profiles", title: t("配置", "Profiles"), Icon: FileSliders },
  { value: "settings", title: t("设置", "Settings"), Icon: Settings2 },
] as const;
type Page = ReturnType<typeof pages>[number]["value"];

type Route = Page | "add" | `source:${string}` | `overrides:${string}` | SettingKey;

function tab(route: Route): Page {
  if (route === "home" || route === "proxy") return route;
  if (route === "profiles" || route === "add" || route.startsWith("source:") || route.startsWith("overrides:")) return "profiles";
  return "settings";
}

const navigation = () => pages().map(({ value, title, Icon }) => ({
  value,
  label: title,
  icon: <Icon aria-hidden className="nav-symbol" />,
}));

const Home = memo(HomeScreen);

export default function App() {
  useMotionSurface();
  useStyleRoot();
  const locale = useLocale();
  useLayoutEffect(() => { document.documentElement.lang = t("zh-CN", "en"); }, [locale]);
  useEffect(() => {
    if (android) void request({ action: "setLanguage", english: document.documentElement.lang === "en" }).catch(() => {});
  }, [locale]);
  const [{ page, shown }, setRoute] = useState<{ page: Route; shown: Route }>({
    page: "home", shown: "home",
  });
  const [profileDraft, setProfileDraft] = useState({ name: "", url: "", local: false });
  const [expanded, setExpanded] = useState<string[]>([]);
  const offsets = useRef(new Map<Route, number>());
  const nodeOffsets = useRef(new Map<string, number>());
  const [traffic, setTraffic] = useState(() => localStorage.getItem("traffic") !== "off");
  const [interval, setInterval] = useState(
    () => intervals.find((item) => item.value === localStorage.getItem("interval"))?.value ?? "1000",
  );
  const client = useProxy(page === "home" && traffic);
  const updates = useAppUpdates();
  const delay = useDelayTest(client.status);
  const { profile } = client.status;
  const currentTab = tab(shown);
  const showProxy = !!profile;
  const tabs = useMemo(() => navigation().filter(item => showProxy || item.value !== "proxy"), [locale, showProxy]);
  const exiting = shown !== page;

  // Only one page owns glass surfaces. A tap during the exit replaces the
  // destination, without ever mounting the intermediate page.
  useLayoutEffect(() => {
    if (!exiting) return;
    const timer = window.setTimeout(() => {
      setRoute(({ page }) => ({ page, shown: page }));
    }, pageMotion().exit);
    return () => clearTimeout(timer);
  }, [exiting]);

  useLayoutEffect(() => {
    nodeOffsets.current.clear();
    offsets.current.delete("proxy");
    setExpanded([]);
  }, [profile?.id, profile?.updatedAt, profile?.overrideRevision]);

  useLayoutEffect(() => {
    if (!profile && page === "proxy") setRoute({ page: "profiles", shown: "profiles" });
  }, [profile, page]);

  const { clearError } = client;
  const navigate = useCallback((next: Route) => {
    clearError();
    const instant = localStorage.getItem("motion") === "off" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Detail navigation skips the outgoing fade. Every new route plays its own entrance.
    setRoute(({ shown }) => ({
      page: next,
      shown: instant || tab(shown) === tab(next) ? next : shown,
    }));
  }, [clearError]);

  const openProfile = useCallback(() => navigate("profiles"), [navigate]);
  const viewSource = useCallback((id: string) => navigate(`source:${id}`), [navigate]);
  const editOverrides = useCallback((id: string) => navigate(`overrides:${id}`), [navigate]);
  const openSettings = useCallback(() => navigate("settings"), [navigate]);
  const addProfile = useCallback((local = false) => {
    setProfileDraft(previous => ({ ...previous, local }));
    navigate("add");
  }, [navigate]);
  const changeTraffic = useCallback((next: boolean) => {
    setTraffic(next);
    localStorage.setItem("traffic", next ? "on" : "off");
  }, []);
  const changeInterval = useCallback((next: string) => {
    setInterval(next);
    localStorage.setItem("interval", next);
  }, []);

  if (!client.ready) return null;

  return (
    <div className="scene shell" data-page={currentTab} data-route={shown}>
      <CommandPalette system="android" hasProfile={showProxy} t={t} navigate={next=>{if(next!=="logs")navigate(next)}}/>
      <main data-glass-skip={shown === "home" ? undefined : ""}>
        <AnimatedContent
          key={locale + shown}
          className="pane"
          initialScrollTop={offsets.current.get(shown)}
          inert={exiting}
          data-leaving={exiting || undefined}
          onScroll={(event) => offsets.current.set(shown, event.currentTarget.scrollTop)}
        >
          {shown === "home" && (
            <Home
              client={client}
              live={client.status.phase === "running"}
              openProfile={profile ? openProfile : addProfile}
              openProxies={() => navigate("proxy")} openRequests={() => navigate("requests")}
              traffic={traffic}
              interval={Number(interval)}
            />
          )}
          {shown === "proxy" && profile && (
            <Proxies
              client={client}
              expanded={expanded}
              onExpand={setExpanded}
              offsets={nodeOffsets}
              delay={delay}
            />
          )}
          {shown === "profiles" && (
            <Profiles client={client} add={addProfile} view={viewSource} editOverrides={editOverrides}
              initialScrollTop={offsets.current.get("profiles") ?? 0} />
          )}
          {shown === "add" && (
            <AddProfile client={client} back={openProfile} draft={profileDraft} setDraft={setProfileDraft} />
          )}
          {shown.startsWith("source:") && (
            <ProfileSource id={shown.slice("source:".length)} back={openProfile} />
          )}
          {shown.startsWith("overrides:") && (
            <ProfileOverridePanel client={client} id={shown.slice("overrides:".length)} back={openProfile} />
          )}
          {currentTab === "settings" && (
            <Settings
              client={client}
              key={shown === "requests" ? client.status.startedAt ?? 0 : undefined}
              detail={shown === "settings" ? undefined : shown as SettingKey}
              open={navigate}
              back={openSettings}
              traffic={traffic}
              interval={interval}
              setTraffic={changeTraffic}
              setInterval={changeInterval}
              updates={updates}
            />
          )}
        </AnimatedContent>
      </main>
      {client.error && (
        <GlassCard role="alert" material="tinted" className="error-banner bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-200">
          {nativeMessage(client.error)}
        </GlassCard>
      )}
      {/* An expanded group can cross the tab bar while sliding into view.
          Keep the bar out of the glass tile's cached backdrop. */}
      <nav aria-label={t("页面导航", "Navigation")} data-glass-skip={shown === "proxy" ? "" : undefined}>
        <AdaptiveTabs
          aria-label={t("页面", "Pages")}
          viewportAnchored
          size="lg"
          options={tabs}
          value={tab(page)}
          onValueChange={navigate}
          className="w-full bg-glacier! [&_[role=radio]]:flex-1 [&_[role=radio]]:flex-col [&_[role=radio]]:min-h-12 [&_[role=radio]]:gap-0.5! [&_[role=radio]]:px-1! [&_[role=radio]]:min-w-0 [&_[role=radio]]:text-[length:var(--nav-size)]! [&_[aria-checked=true]]:text-accent! [&_[aria-checked=false]]:text-muted!"
          highlightClassName="bg-paper shadow-sm"
        />
      </nav>
    </div>
  );
}
