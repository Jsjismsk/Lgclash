import { useState } from "react";
import {
  Archive, ArrowUpDown, ChartPie, Route, ChevronRight, CloudCog,
  Gavel, Info, Languages, ListChecks, LoaderCircle, Paintbrush, Plus, Settings2, Wrench,
} from "lucide-react";
import { Stethoscope } from "lucide-react";
import { version } from "../package.json";
import { HeaderButton } from "./Toolbar";
import { HealthCheck } from "./experience/HealthCheck";
import type { NetworkSettings } from "./proxy";
import { slideMode,modeKey } from "./theme/slideMode";
import { PageTitle } from "@/PageTitle";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldTitle } from "@/components/ui/field";
import { ItemGroup } from "@/components/ui/item";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { About } from "@/About";
import type { AppUpdates } from "@/appUpdates";
import { DetailHeader } from "@/Detail";
import { android, intervals, request, type ProxyClient } from "@/proxy";
import { useAppearance } from "@/theme/appearance";
import { ThemePanel } from "@/theme/ThemePanel";
import { Requests } from "@/Requests";
import { setTransitions } from "./experience/Studio";
import { RuleDesk } from "./routing/RuleDesk";
import { Backup } from "@/Backup";
import { NetworkPanel } from "@/NetworkPanel";
import { Resources, Usage } from "@/Tools";
import { Choices, Toggle } from "@/SettingControls";
import { chooseLanguage, language, t, type Language } from "@/locale";
import "./settings.css";

const inspect = <T,>(query: object) => request<T>({action: "inspectRules", query});
const menu = () => [
  {
    title: t("工具", "Tools"),
    items: [
      { id: "requests", label: t("请求", "Requests"), Icon: ArrowUpDown },
      { id: "rules", label: t("分流规则", "Routing rules"), Icon: Route },
      { id: "resources", label: t("资源", "Resources"), Icon: Archive },
      { id: "usage", label: t("流量使用情况", "Data usage"), Icon: ChartPie },
    ],
  },
  {
    title: t("偏好设置", "Preferences"),
    items: [
      { id: "language", label: t("语言", "Language"), Icon: Languages },
      { id: "theme", label: t("主题", "Theme"), Icon: Paintbrush },
      { id: "access", label: t("访问控制", "App access"), Icon: ListChecks },
      { id: "backup", label: t("备份与恢复", "Backup & restore"), Icon: CloudCog },
      { id: "advanced", label: t("高级配置", "Advanced"), Icon: Wrench },
      { id: "general", label: t("常规", "General"), Icon: Settings2 },
    ],
  },
  {
    title: t("其他", "Other"),
    items: [
      { id: "disclaimer", label: t("免责声明", "Disclaimer"), Icon: Gavel },
      { id: "about", label: t("关于", "About"), Icon: Info },
    ],
  },
] as const;
export type SettingKey = ReturnType<typeof menu>[number]["items"][number]["id"];

type Preferences = {
  traffic: boolean;
  setTraffic: (show: boolean) => void;
  interval: string;
  setInterval: (value: string) => void;
};

export function Settings({ detail, client, open, back, updates, ...preferences }: Preferences & {
  detail?: SettingKey;
  client: ProxyClient;
  open: (item: SettingKey) => void;
  back: () => void;
  updates: AppUpdates;
}) {
  const [overlay, setOverlay] = useState(false);
  const sections = menu();
  const entry = sections.flatMap(section => [...section.items]).find(item => item.id === detail);
  const { prefs,graphics,reduceMotion,support } = useAppearance();
  const running = client.status.phase === "running";
  if (detail === "requests") return <Requests back={back} />;
  if (detail === "theme") return <ThemePanel back={back} />;
  if (detail === "backup") return <Backup back={back} />;
  if (detail === "access" || detail === "advanced") {
    return <NetworkPanel access={detail === "access"} back={back} client={client} />;
  }
  if (entry && detail === "about") return (
    <section className="page tools-page" data-stagger="">
      <DetailHeader title={entry.label} back={back} />
      <About updates={updates} />
    </section>
  );
  if (entry) return (
    <section className="page tools-page settings-ui" data-stagger="">
      <DetailHeader title={entry.label} back={overlay ? () => setOverlay(false) : back} />
      {detail === "rules" && (client.status.profile
        ? <RuleDesk key={client.status.startedAt ?? "offline"} t={t} call={inspect} running={running}/>
        : <p className="hint">{t("请先在配置页添加配置。", "Add a profile to inspect its rules.")}</p>)}
      {detail === "resources" && <Resources client={client} open={overlay} onOpenChange={setOverlay} />}
      {detail === "usage" && <Usage running={running} open={overlay} onOpenChange={setOverlay} />}
      {detail === "language" && <LanguagePanel />}
      {detail === "general" && <General {...preferences} />}
      {detail === "disclaimer" && <Disclaimer />}
    </section>
  );

  return (
    <section className="page settings settings-ui" data-stagger="">
      <header className="page-header">
        <PageTitle>{t("设置", "Settings")}</PageTitle>
        <div className="page-header-actions">
          <HealthCheck t={t} trigger={<HeaderButton iconOnly aria-label={t("本机诊断","Local diagnostics")} className="bg-glacier text-accent" icon={<Stethoscope aria-hidden/>}/>}
            read={async()=>{
              const {profile,mode,network,groups,phase,warning,error}=client.status;
              const saved=await request<NetworkSettings>({action:"networkSettings"}).catch(()=>undefined);
              return {platform:"Android",version,profile:!!profile,running,mode,problem:phase==="error"||!!error||!!warning,
                tun:network?.tunEnabled??saved?.tunEnabled,system:network?.systemProxy??saved?.systemProxy,
                graphics,webgl:support,reduced:reduceMotion,networkFailed:!saved,
                dns:network?.dnsEnabled??saved?.activeDnsEnabled,ipv6:network?.ipv6,dns6:network?.dnsIpv6,
                dnsHijack:saved?.dnsHijack,access:saved?.access,emptyList:saved?.packages?.length===0,
                rules:groups.some(group=>!group.implicit||mode==="global")};
            }}/>
        </div>
      </header>
      {sections.map(({ title, items }) => (
        <section key={title} className="settings-section">
          <h2>{title}</h2>
          <ItemGroup className="settings-list settings-menu">
            {items.map(({ id, label, Icon }) => (
              <div role="listitem" key={id}>
                <Button type="button" variant="ghost" className="settings-row" onClick={() => open(id)}>
                  <Icon className="nav-symbol" data-icon="inline-start" aria-hidden strokeWidth={1.8} />
                  <span className="flex-1 text-left">{label}</span>
                  {id === "language" && <span className="text-sm text-muted">{languageNames()[language()]}</span>}
                  {id === "theme" && (
                    <span className="flex items-center gap-2 text-sm text-muted">
                      <span className="palette-sample" aria-hidden>
                        {prefs.colors.map((color, i) => <span key={i} style={{ background: color }} />)}
                      </span>
                      {{ light: t("浅色", "Light"), dark: t("深色", "Dark"), system: t("跟随系统", "System") }[prefs.mode]}
                    </span>
                  )}
                  <ChevronRight data-icon="inline-end" aria-hidden />
                </Button>
              </div>
            ))}
          </ItemGroup>
        </section>
      ))}
    </section>
  );
}

function languageNames(): Record<Language, string> {
  return { system: t("跟随系统", "System"), zh: "简体中文", en: "English" };
}

function LanguagePanel() {
  const names = languageNames();
  return <RadioGroup aria-label={t("语言", "Language")} value={language()} className="settings-list settings-menu gap-0"
    onValueChange={value => {
      if (value === "zh" || value === "en" || value === "system") chooseLanguage(value);
    }}>
    {(Object.keys(names) as Language[]).map(id =>
      <Field key={id} orientation="horizontal" className="settings-row language-row">
        <FieldLabel htmlFor={"language-" + id}>{names[id]}</FieldLabel>
        <RadioGroupItem id={"language-" + id} value={id} />
      </Field>)}
  </RadioGroup>;
}

function General({ traffic, setTraffic, interval, setInterval }: Preferences) {
  const [motion, setMotion] = useState(() => localStorage.getItem("motion") !== "off");
  const [slideStyle,setSlideStyle]=useState(()=>slideMode(localStorage.getItem(modeKey)));
  const [tapToConnect, setTapToConnect] = useState(() => localStorage.getItem("tapToConnect") === "on");
  return <FieldGroup className="tool-fields preferences" data-stagger="">
    {android && <QuickSettingsTile />}
    <Toggle label={t("轻点启动代理", "Tap to connect")}
      description={t("开启后，主页用单击按钮代替滑动确认。", "Use a single tap on Home in place of the slide gesture.")}
      checked={tapToConnect} set={enabled => {
        localStorage.setItem("tapToConnect", enabled ? "on" : "off");
        setTapToConnect(enabled);
      }} />
    {!tapToConnect&&<Field className="tool-field">
      <FieldTitle>{t("滑块渲染","Connection slider")}</FieldTitle>
      <Choices label={t("滑块渲染","Connection slider")} value={slideStyle} onChange={next=>{
        localStorage.setItem(modeKey,next);setSlideStyle(next);
      }} choices={[["auto",t("自动","Auto")],["glass",t("玻璃","Glass")],["light",t("轻量","Light")]] as const}/>
      <FieldDescription>{t("自动模式平时使用玻璃滑块，静态渲染时改用轻量滑块。轻量模式只需从手柄向右拖过九成并松开，点按轨道不会连接。","Auto uses glass, switching to light for static rendering. In Light mode, drag the handle at least 90% to the right and release. Tapping the track does not connect.")}</FieldDescription>
    </Field>}
    <Toggle label={t("主页显示实时流量", "Show live traffic")} checked={traffic} set={setTraffic} />
    <Field className="tool-field" data-disabled={!traffic}>
      <FieldTitle>{t("流量刷新频率", "Traffic refresh rate")}</FieldTitle>
      <Choices label={t("流量刷新频率", "Traffic refresh rate")} value={interval} onChange={setInterval} disabled={!traffic}
        choices={intervals.map(item => [item.value, item.label] as const)} />
      <FieldDescription>{t("离开主页后暂停实时速率刷新，流量统计继续累计。", "Live speed updates pause away from Home. Usage totals keep counting.")}</FieldDescription>
    </Field>
    <Toggle label={t("页面切换动画", "Page transitions")} checked={motion} set={enabled => {
      setTransitions(enabled);
      setMotion(enabled);
    }} />
  </FieldGroup>;
}

type TileResult = "added" | "present" | "cancelled" | "manual" | "busy" | "failed";

function QuickSettingsTile() {
  const [state, setState] = useState<TileResult | "idle" | "pending">("idle");
  const pending = state === "pending";
  const manual = t("下拉控制中心，点「编辑」，将 Lgclash 添加到快捷开关。",
    "Swipe down, tap Edit in Quick Settings and add Lgclash.");
  const messages = {
    idle: t("首次授权后，无需打开应用即可连接或断开代理。",
      "Once authorized, connect or disconnect without opening the app."),
    pending: t("等待系统确认…", "Waiting for confirmation…"),
    added: t("已添加。下拉控制中心即可连接或断开代理。", "Tile added. Swipe down to connect or disconnect."),
    present: t("控制中心已有此开关。", "The tile is already in Quick Settings."),
    cancelled: t("已取消添加。", "Canceled. ") + manual,
    manual,
    busy: t("已有添加请求，请先完成系统确认。", "A request is already open. Complete it first."),
    failed: t("未能自动添加。", "Couldn’t add the tile. ") + manual,
  };

  async function add() {
    if (pending) return;
    setState("pending");
    try {
      const { result } = await request<{ result: TileResult }>({ action: "addProxyTile" });
      setState(result);
    } catch {
      setState("failed");
    }
  }

  return <Field className="tool-field" aria-labelledby="tile-title">
    <FieldTitle id="tile-title">{t("控制中心快捷开关", "Quick Settings tile")}</FieldTitle>
    <Button type="button" variant="outline" size="lg" aria-describedby="tile-help"
      disabled={pending} aria-busy={pending} onClick={add}>
      {pending ? <LoaderCircle data-icon="inline-start" className="motion-safe:animate-spin" /> : <Plus data-icon="inline-start" />}
      {t("添加到控制中心", "Add tile")}
    </Button>
    <FieldDescription id="tile-help" role="status">{messages[state]}</FieldDescription>
  </Field>;
}

function Disclaimer() {
  return <div className="tool-fields policy-cards" data-stagger="">
    <Card>
      <CardHeader><CardTitle role="heading" aria-level={2}>{t("使用范围", "Intended use")}</CardTitle></CardHeader>
      <CardContent><p>{t("本应用是本地代理客户端，不提供订阅或节点。请仅在获准使用的网络中连接，并遵守当地法律及网络管理要求。", "This client does not supply subscriptions or servers. Use it on authorized networks and follow applicable rules.")}</p></CardContent>
    </Card>
    <Card>
      <CardHeader><CardTitle role="heading" aria-level={2}>{t("流量去向", "Traffic routing")}</CardTitle></CardHeader>
      <CardContent><p>{t("TUN 接管受管应用的流量。仅开启系统代理时，忽略代理设置的应用会直连。IPv6 和 DNS 取决于配置及覆写。节点运营方和 DNS 服务商可能看到连接信息，请仅使用可信配置。", "TUN routes traffic from included apps. With only the system proxy on, apps that ignore it connect directly. Profiles and overrides control IPv6 and DNS. Proxy and DNS operators may see connection metadata. Use trusted profiles.")}</p></CardContent>
    </Card>
    <Card>
      <CardHeader><CardTitle role="heading" aria-level={2}>{t("本地数据", "Local data")}</CardTitle></CardHeader>
      <CardContent><p>{t("配置原文可能包含密钥，请勿公开。请求记录和应用图标仅用于本机展示，断开后清除请求记录。每日流量统计可在设置中清空。", "Keep profile contents private. Requests and app icons are displayed locally. Requests are cleared on disconnect. You can clear daily usage in Settings.")}</p></CardContent>
    </Card>
  </div>;
}
