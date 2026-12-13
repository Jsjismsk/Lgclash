import { useState } from "react";
import {
  Archive, ArrowUpRight, ArrowUpDown, ChartPie, ChevronRight, CloudCog,
  Check, Gavel, Info, Languages, ListChecks, Paintbrush, Settings2, Wrench,
} from "lucide-react";
import { PageTitle } from "@/PageTitle";
import { version } from "../package.json";
import appIcon from "@/assets/icon.webp";
import { GlassButton, GlassCard } from "@/components/liquid-glass";
import { DetailHeader } from "@/Detail";
import { android, intervals, request, type ProxyClient } from "@/proxy";
import { useAppearance } from "@/theme/appearance";
import { ThemePanel } from "@/theme/ThemePanel";
import { Requests } from "@/Requests";
import { Backup } from "@/Backup";
import { NetworkPanel } from "@/NetworkPanel";
import { Resources, Usage } from "@/Tools";
import { Choices, Toggle } from "@/SettingControls";
import { chooseLanguage, language, t, type Language } from "@/locale";
import "./settings.css";

const menu = () => [
  {
    title: t("工具", "Tools"),
    items: [
      { id: "requests", label: t("请求", "Requests"), Icon: ArrowUpDown },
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

export function Settings({ detail, client, open, back, ...preferences }: Preferences & {
  detail?: SettingKey;
  client: ProxyClient;
  open: (item: SettingKey) => void;
  back: () => void;
}) {
  const sections = menu();
  const entry = sections.flatMap(section => [...section.items]).find(item => item.id === detail);
  const { prefs } = useAppearance();
  const running = client.status.phase === "running";
  if (detail === "requests") return <Requests back={back} />;
  if (detail === "theme") return <ThemePanel back={back} />;
  if (detail === "backup") return <Backup back={back} />;
  if (detail === "access" || detail === "advanced") {
    return <NetworkPanel access={detail === "access"} back={back} running={running || client.locked} />;
  }
  if (entry) return (
    <section className="page tools-page" data-stagger="">
      <DetailHeader title={entry.label} back={back} />
      {detail === "resources" && <Resources client={client} />}
      {detail === "usage" && <Usage running={running} />}
      {detail === "language" && <LanguagePanel />}
      {detail === "general" && <General {...preferences} />}
      {detail === "disclaimer" && <Disclaimer />}
      {detail === "about" && <About />}
    </section>
  );

  return (
    <section className="page settings" data-stagger="">
      <PageTitle>{t("设置", "Settings")}</PageTitle>
      {sections.map(({ title, items }) => (
        <section key={title} className="settings-section">
          <h2>{title}</h2>
          <ul className="settings-list settings-menu">
            {items.map(({ id, label, Icon }) => (
              <li key={id}>
                <button type="button" className="settings-row" onClick={() => open(id)}>
                  <Icon aria-hidden size={20} strokeWidth={1.8} />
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
                  <ChevronRight aria-hidden size={17} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}

const repository = "https://github.com/Jsjismsk/Lscla";

function About() {
  const [failed, setFailed] = useState(false);
  async function openRepository() {
    setFailed(false);
    if (!android) {
      window.open(repository, "_blank", "noopener,noreferrer");
      return;
    }
    try {
      await request({ action: "openRepository" });
    } catch {
      setFailed(true);
    }
  }
  return (
    <div className="about" data-stagger="">
      <div className="grid justify-items-center gap-2 py-5 text-center">
        <img src={appIcon} width="100" height="100" alt="" />
        <h2 className="text-xl">Liquid Glass Proxy</h2>
        <p className="hint">Android {version} · Mihomo 1.19.35</p>
      </div>
      <GlassCard material="tinted" className="bg-ice p-5 text-sm leading-relaxed">
        {t("VPN 在本机运行。订阅链接和配置保存在应用私有目录，删除配置时一并清除。", "The VPN runs on this device. Removing a profile also deletes its link and configuration from app storage.")}
      </GlassCard>
      <GlassButton
        size="lg" material="tinted" className="w-full bg-glacier text-accent"
        icon={<ArrowUpRight />} aria-label={t("在 GitHub 上查看项目", "Open project on GitHub")} onClick={() => void openRepository()}
      >
        GitHub
      </GlassButton>
      <p className="select-text text-center text-sm text-muted wrap-anywhere">{repository}</p>
      {failed && <p className="hint" role="alert">{t("无法打开浏览器，请复制上方地址。", "Copy the link above to your browser.")}</p>}
    </div>
  );
}


function languageNames(): Record<Language, string> {
  return { system: t("跟随系统", "System"), zh: "简体中文", en: "English" };
}

function LanguagePanel() {
  const names = languageNames();
  return <ul className="settings-list settings-menu">
    {(Object.keys(names) as Language[]).map(id =>
      <li key={id}>
        <button type="button" className="settings-row" aria-pressed={language() === id} onClick={() => chooseLanguage(id)}>
          <span className="flex-1 text-left">{names[id]}</span>
          {language() === id && <Check size={19} className="text-accent!" />}
        </button>
      </li>)}
  </ul>;
}

function General({ traffic, setTraffic, interval, setInterval }: Preferences) {
  const [motion, setMotion] = useState(() => localStorage.getItem("motion") !== "off");
  return <div className="tool-fields" data-stagger="">
    <Toggle label={t("主页显示实时流量", "Show live traffic")} checked={traffic} set={setTraffic} />
    <div className="tool-field" inert={!traffic} aria-disabled={!traffic}>
      <h2>{t("流量刷新频率", "Traffic refresh rate")}</h2>
      <Choices label={t("流量刷新频率", "Traffic refresh rate")} value={interval} onChange={setInterval}
        choices={intervals.map(item => [item.value, item.label] as const)} />
      <p className="hint">{t("离开主页后暂停实时速率刷新，流量统计继续累计。", "Live speed updates pause away from Home. Usage totals keep counting.")}</p>
    </div>
    <Toggle label={t("页面切换动画", "Page transitions")} checked={motion} set={enabled => {
      localStorage.setItem("motion", enabled ? "on" : "off");
      setMotion(enabled);
    }} />
  </div>;
}

function Disclaimer() {
  return <div className="tool-fields" data-stagger="">
    <section className="tool-field">
      <h2>{t("使用范围", "Intended use")}</h2>
      <p>{t("本应用是本地代理客户端，不提供订阅或节点。请仅在获准使用的网络中连接，并遵守当地法律及网络管理要求。", "This client does not supply subscriptions or servers. Use it on authorized networks and follow applicable rules.")}</p>
    </section>
    <section className="tool-field">
      <h2>{t("流量去向", "Traffic routing")}</h2>
      <p>{t("TUN 接管受管应用的流量。仅开启系统代理时，忽略代理设置的应用会直连。IPv6 和 DNS 取决于配置及覆写。节点运营方和 DNS 服务商可能看到连接信息，请仅使用可信配置。", "TUN routes traffic from included apps. With only the system proxy on, apps that ignore it connect directly. Profiles and overrides control IPv6 and DNS. Proxy and DNS operators may see connection metadata. Use trusted profiles.")}</p>
    </section>
    <section className="tool-field">
      <h2>{t("本地数据", "Local data")}</h2>
      <p>{t("配置原文可能包含密钥，请勿公开。请求记录和应用图标仅用于本机展示，断开后清除请求记录。每日流量统计可在设置中清空。", "Keep profile contents private. Requests and app icons are displayed locally. Requests are cleared on disconnect. You can clear daily usage in Settings.")}</p>
    </section>
  </div>;
}
