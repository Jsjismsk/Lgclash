import { useState } from "react";
import {
  Archive, ArrowUpRight, ArrowUpDown, ChartPie, ChevronRight, CloudCog,
  Gavel, Info, Languages, ListChecks, Paintbrush, Settings2, Wrench,
} from "lucide-react";
import { PageTitle } from "@/PageTitle";
import { version } from "../package.json";
import appIcon from "@/assets/icon.webp";
import { GlassButton, GlassCard, GlassTabs } from "@/components/liquid-glass";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import { DetailHeader } from "@/Detail";
import { android, intervals, request } from "@/proxy";
import { useAppearance } from "@/theme/appearance";
import { ThemePanel } from "@/theme/ThemePanel";
import { Requests } from "@/Requests";

const sections = [
  {
    title: "工具",
    items: [
      { id: "requests", label: "请求", Icon: ArrowUpDown },
      { id: "resources", label: "资源", Icon: Archive },
      { id: "usage", label: "流量使用情况", Icon: ChartPie },
    ],
  },
  {
    title: "偏好设置",
    items: [
      { id: "language", label: "语言", Icon: Languages },
      { id: "theme", label: "主题", Icon: Paintbrush },
      { id: "access", label: "访问控制", Icon: ListChecks },
      { id: "backup", label: "备份与恢复", Icon: CloudCog },
      { id: "advanced", label: "高级配置", Icon: Wrench },
      { id: "general", label: "常规", Icon: Settings2 },
    ],
  },
  {
    title: "其他",
    items: [
      { id: "disclaimer", label: "免责声明", Icon: Gavel },
      { id: "about", label: "关于", Icon: Info },
    ],
  },
] as const;
const entries = sections.flatMap((section) => [...section.items]);
export type SettingKey = (typeof entries)[number]["id"];

type Preferences = {
  traffic: boolean;
  setTraffic: (show: boolean) => void;
  interval: string;
  setInterval: (value: string) => void;
};

export function Settings({ detail, open, back, ...preferences }: Preferences & {
  detail?: SettingKey;
  open: (item: SettingKey) => void;
  back: () => void;
}) {
  const entry = entries.find((item) => item.id === detail);
  const { prefs } = useAppearance();
  if (detail === "requests") return <Requests back={back} />;
  if (detail === "theme") return <ThemePanel back={back} />;
  if (entry) return (
    <section className="page" data-stagger="">
      <DetailHeader title={entry.label} back={back} />
      {detail === "about" ? <About /> : detail === "general" ? <General {...preferences} /> : (
        <div className="empty-state my-auto pb-16">
          <entry.Icon aria-hidden size={44} strokeWidth={1.4} className="text-muted" />
          <p className="hint">此页面暂未开放</p>
        </div>
      )}
    </section>
  );

  return (
    <section className="page settings" data-stagger="">
      <PageTitle>设置</PageTitle>
      {sections.map(({ title, items }) => (
        <section key={title} className="settings-section">
          <h2>{title}</h2>
          <ul className="settings-list">
            {items.map(({ id, label, Icon }) => (
              <li key={id}>
                <button type="button" className="settings-row" onClick={() => open(id)}>
                  <Icon aria-hidden size={20} strokeWidth={1.8} />
                  <span className="flex-1 text-left">{label}</span>
                  {id === "language" && <span className="text-sm text-muted">简体中文</span>}
                  {id === "theme" && (
                    <span className="flex items-center gap-2 text-sm text-muted">
                      <span className="palette-sample" aria-hidden>
                        {prefs.colors.map((color, i) => <span key={i} style={{ background: color }} />)}
                      </span>
                      {{ light: "浅色", dark: "深色", system: "跟随系统" }[prefs.mode]}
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
        VPN 在本机运行。订阅链接和配置保存在应用私有目录，删除配置时一并清除。
      </GlassCard>
      <GlassButton
        size="lg" material="tinted" className="w-full bg-glacier text-accent"
        icon={<ArrowUpRight />} aria-label="在 GitHub 上查看项目" onClick={() => void openRepository()}
      >
        GitHub
      </GlassButton>
      <p className="select-text text-center text-sm text-muted">{repository}</p>
      {failed && <p className="hint" role="alert">无法打开浏览器，请复制上方地址。</p>}
    </div>
  );
}

const tabs = "w-full bg-glacier! [&_[role=radio]]:flex-1 [&_[role=radio]]:px-2! [&_[aria-checked=true]]:text-accent! [&_[aria-checked=false]]:text-muted!";

function General({
  traffic,
  setTraffic,
  interval,
  setInterval,
}: Preferences) {
  const { dark, ink } = useAppearance();
  return (
    <div className="block-section" data-stagger="">
      <div className="grid pb-3 [&_[data-theme]]:justify-between">
        <Switch
          theme={dark ? "dark" : "light"}
          color={ink}
          label="主页显示实时流量"
          labelSide="left"
          size="lg"
          checked={traffic}
          onChange={setTraffic}
        />
      </div>
      <h2>流量刷新频率</h2>
      <div inert={!traffic} aria-disabled={!traffic}>
        <GlassTabs
          aria-label="流量刷新频率"
          size="lg"
          options={intervals}
          value={interval}
          className={tabs}
          highlightClassName="bg-paper shadow-sm"
          onValueChange={setInterval}
        />
      </div>
      <p className="hint">离开主页后暂停流量刷新，不影响 VPN 连接。</p>
    </div>
  );
}
