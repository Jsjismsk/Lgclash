import { lazy, startTransition, Suspense, useState } from "react";
import { FileText, House, Settings2, Waypoints } from "lucide-react";
import { GlassCard, GlassTabs, setGlassTempo } from "@/components/liquid-glass";
import { Home } from "@/Home";
import { intervals, useProxy } from "@/proxy";

setGlassTempo("quick");

const Profiles = lazy(() => import("@/Pages").then(({ Profiles }) => ({ default: Profiles })));
const Proxies = lazy(() => import("@/Pages").then(({ Proxies }) => ({ default: Proxies })));
const Settings = lazy(() => import("@/Pages").then(({ Settings }) => ({ default: Settings })));

const pages = [
  { value: "home", title: "主页", Icon: House },
  { value: "proxy", title: "代理", Icon: Waypoints },
  { value: "profiles", title: "配置", Icon: FileText },
  { value: "settings", title: "设置", Icon: Settings2 },
] as const;
type Page = (typeof pages)[number]["value"];

const navigation = pages.map(({ value, title, Icon }) => ({
  value,
  label: (
    <span className="flex flex-col items-center gap-0.5 text-[11px] leading-3">
      <Icon strokeWidth={1.8} />
      {title}
    </span>
  ),
}));

export default function App() {
  const [page, setPage] = useState<Page>("home");
  const [visited, setVisited] = useState<Page[]>(["home"]);
  const [traffic, setTraffic] = useState(() => localStorage.getItem("traffic") !== "off");
  const [interval, setInterval] = useState(
    () =>
      intervals.find((item) => item.value === localStorage.getItem("interval"))?.value ?? "1000",
  );
  const client = useProxy(page === "home" && traffic);

  function navigate(next: Page) {
    client.clearError();
    startTransition(() => {
      setVisited((current) => (current.includes(next) ? current : [...current, next]));
      setPage(next);
    });
  }

  const openProfile = () => navigate("profiles");
  return (
    <div className="scene shell mx-auto flex max-w-[480px] flex-col" data-page={page}>
      <main className="relative min-h-0 flex-1 overflow-clip">
        {/* Reuse the mounted glass surfaces. Offscreen panes are inert and
              outside the engine's IntersectionObserver viewport. */}
        <div className="pane" inert={page !== "home"}>
          <Home
            client={client}
            visible={page === "home"}
            openProfile={openProfile}
            traffic={traffic}
            interval={Number(interval)}
          />
        </div>
        <Suspense>
          {visited.includes("proxy") && (
            <div className="pane" inert={page !== "proxy"}>
              <Proxies client={client} openProfile={openProfile} />
            </div>
          )}
          {visited.includes("profiles") && (
            <div className="pane" inert={page !== "profiles"}>
              <Profiles client={client} goHome={() => navigate("home")} />
            </div>
          )}
          {visited.includes("settings") && (
            <div className="pane" inert={page !== "settings"}>
              <Settings
                traffic={traffic}
                interval={interval}
                setTraffic={(next) => {
                  setTraffic(next);
                  localStorage.setItem("traffic", next ? "on" : "off");
                }}
                setInterval={(next) => {
                  setInterval(next);
                  localStorage.setItem("interval", next);
                }}
              />
            </div>
          )}
        </Suspense>
      </main>
      {client.error && (
        <GlassCard
          role="alert"
          className="mx-5 mt-3 bg-rose-50 px-5 py-3 text-sm text-rose-800"
          material="tinted"
        >
          {client.error}
        </GlassCard>
      )}
      <nav className="mx-5 mt-5 flex" aria-label="页面导航">
        <GlassTabs
          aria-label="页面"
          options={navigation}
          size="lg"
          value={page}
          onValueChange={navigate}
          className="w-full bg-mist! p-2! [&_[role=radio]]:flex-1 [&_[role=radio]]:px-1! [&_[aria-checked=false]]:text-muted! [&_[aria-checked=true]]:text-accent! [&_svg]:size-5!"
          highlightClassName="bg-white shadow-sm"
        />
      </nav>
    </div>
  );
}
