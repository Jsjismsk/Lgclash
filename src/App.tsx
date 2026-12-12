import { memo, useCallback, useState } from "react";
import { FileSliders, House, Settings2, Waypoints } from "lucide-react";
import { Home as HomeScreen } from "@/Home";
import * as Screens from "@/Pages";
import { intervals, useProxy } from "@/proxy";

const pages = [
  { value: "home", title: "主页", Icon: House },
  { value: "proxy", title: "代理", Icon: Waypoints },
  { value: "profiles", title: "配置", Icon: FileSliders },
  { value: "settings", title: "设置", Icon: Settings2 },
] as const;
type Page = (typeof pages)[number]["value"];

const Home = memo(HomeScreen);
const Profiles = memo(Screens.Profiles);
const Proxies = memo(Screens.Proxies);
const Settings = memo(Screens.Settings);

export default function App() {
  const [page, setPage] = useState<Page>("home");
  const [traffic, setTraffic] = useState(() => localStorage.getItem("traffic") !== "off");
  const [interval, setInterval] = useState(
    () => intervals.find((item) => item.value === localStorage.getItem("interval"))?.value ?? "1000",
  );
  const client = useProxy(page === "home" && traffic);
  const navigate = useCallback((next: Page) => {
    client.clearError();
    setPage(next);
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
    <div className="scene shell" data-page={page}>
      <main>
        {/* Retain form state and scroll offsets across tab switches. */}
        <div className="pane" inert={page !== "home"}>
          <Home
            client={client}
            live={page === "home" && client.status.phase === "running"}
            openProfile={openProfile}
            openProxy={openProxy}
            traffic={traffic}
            interval={Number(interval)}
          />
        </div>
        <div className="pane" inert={page !== "proxy"}>
          <Proxies client={client} openProfile={openProfile} />
        </div>
        <div className="pane" inert={page !== "profiles"}>
          <Profiles client={client} goHome={goHome} />
        </div>
        <div className="pane" inert={page !== "settings"}>
          <Settings
            traffic={traffic}
            interval={interval}
            setTraffic={changeTraffic}
            setInterval={changeInterval}
          />
        </div>
      </main>
      {client.error && <p role="alert" className="error-banner">{client.error}</p>}
      <nav className="dock glass" aria-label="页面导航">
        <span className="dock-lens" aria-hidden />
        {pages.map(({ value, title, Icon }) => (
          <button
            key={value}
            name={value}
            aria-current={page === value ? "page" : undefined}
            onClick={() => navigate(value)}
          >
            <Icon size={22} strokeWidth={1.8} aria-hidden />
            {title}
          </button>
        ))}
      </nav>
    </div>
  );
}
