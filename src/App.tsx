import { memo, useCallback, useLayoutEffect, useRef, useState } from "react";
import { FileSliders, House, Settings2, Waypoints } from "lucide-react";
import { GlassCard, GlassTabs, setGlassTempo } from "@/components/liquid-glass";
import { Home as HomeScreen } from "@/Home";
import * as Screens from "@/Pages";
import { useDelayTest } from "@/delay";
import { intervals, useProxy } from "@/proxy";

setGlassTempo("quick");

const pages = [
  { value: "home", title: "主页", Icon: House },
  { value: "proxy", title: "代理", Icon: Waypoints },
  { value: "profiles", title: "配置", Icon: FileSliders },
  { value: "settings", title: "设置", Icon: Settings2 },
] as const;
type Page = (typeof pages)[number]["value"];

const navigation = pages.map(({ value, title, Icon }) => ({
  value,
  label: title,
  icon: <Icon aria-hidden />,
}));

const Home = memo(HomeScreen);
const Profiles = memo(Screens.Profiles);
const Proxies = memo(Screens.Proxies);
const Settings = memo(Screens.Settings);

export default function App() {
  const [{ page, shown }, setRoute] = useState<{ page: Page; shown: Page }>({
    page: "home", shown: "home",
  });
  const [url, setUrl] = useState("");
  const [groupName, setGroupName] = useState("");
  const pane = useRef<HTMLDivElement>(null);
  const offsets = useRef(new Map<Page, number>());
  const nodeOffsets = useRef(new Map<string, number>());
  const [traffic, setTraffic] = useState(() => localStorage.getItem("traffic") !== "off");
  const [interval, setInterval] = useState(
    () => intervals.find((item) => item.value === localStorage.getItem("interval"))?.value ?? "1000",
  );
  const client = useProxy(page === "home" && traffic);
  const group = Screens.selectedGroup(client.status, groupName);
  const delay = useDelayTest(client.status, group?.name);
  const exiting = shown !== page;

  // Only one page owns glass surfaces. A tap during the exit replaces the
  // destination, without ever mounting the intermediate page.
  useLayoutEffect(() => {
    if (!exiting) return;
    const timer = window.setTimeout(() => {
      setRoute(({ page }) => ({ page, shown: page }));
    }, 85);
    return () => clearTimeout(timer);
  }, [exiting]);

  useLayoutEffect(() => {
    pane.current!.scrollTop = offsets.current.get(shown) ?? 0;
  }, [shown]);

  useLayoutEffect(() => {
    nodeOffsets.current.clear();
    setGroupName("");
  }, [client.status.profile?.updatedAt]);

  const navigate = useCallback((next: Page) => {
    client.clearError();
    const instant = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setRoute(({ shown }) => ({ page: next, shown: instant ? next : shown }));
  }, [client]);

  const openProfile = useCallback(() => navigate("profiles"), [navigate]);
  const openProxy = useCallback(() => navigate("proxy"), [navigate]);
  const goHome = useCallback(() => navigate("home"), [navigate]);
  const changeTraffic = useCallback((next: boolean) => {
    setTraffic(next);
    localStorage.setItem("traffic", next ? "on" : "off");
  }, []);
  const changeInterval = useCallback((next: string) => {
    setInterval(next);
    localStorage.setItem("interval", next);
  }, []);

  return (
    <div className="scene shell" data-page={shown}>
      <main>
        <div
          className="pane"
          inert={exiting}
          ref={pane}
          onScroll={(event) => offsets.current.set(shown, event.currentTarget.scrollTop)}
        >
          {shown === "home" && (
            <Home
              client={client}
              live={client.status.phase === "running"}
              openProfile={openProfile}
              openProxy={openProxy}
              traffic={traffic}
              interval={Number(interval)}
            />
          )}
          {shown === "proxy" && (
            <Proxies
              client={client}
              openProfile={openProfile}
              group={group}
              setGroupName={setGroupName}
              offsets={nodeOffsets}
              delay={delay}
            />
          )}
          {shown === "profiles" && (
            <Profiles client={client} goHome={goHome} url={url} setUrl={setUrl} />
          )}
          {shown === "settings" && (
            <Settings
              traffic={traffic}
              interval={interval}
              setTraffic={changeTraffic}
              setInterval={changeInterval}
            />
          )}
        </div>
      </main>
      {client.error && (
        <GlassCard role="alert" material="tinted" className="error-banner bg-rose-50 text-rose-800">
          {client.error}
        </GlassCard>
      )}
      <nav aria-label="页面导航">
        <GlassTabs
          aria-label="页面"
          size="lg"
          options={navigation}
          value={page}
          onValueChange={navigate}
          className="w-full bg-glacier! [&_[role=radio]]:flex-1 [&_[role=radio]]:gap-1! [&_[role=radio]]:px-1! [&_[aria-checked=true]]:text-accent! [&_[aria-checked=false]]:text-muted!"
          highlightClassName="bg-white shadow-sm"
        />
      </nav>
    </div>
  );
}
