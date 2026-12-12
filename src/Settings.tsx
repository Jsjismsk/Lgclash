import { useState } from "react";
import {
  Archive, ArrowUpRight, ArrowUpDown, ChartPie, ChevronRight, ChevronsUpDown, CloudCog,
  Gavel, Info, Languages, ListChecks, Paintbrush, Settings2, Wrench,
} from "lucide-react";
import { PageTitle } from "@/PageTitle";
import { version } from "../package.json";
import appIcon from "@/assets/icon.webp";
import {
  GlassButton, GlassButtonGroup, GlassButtonGroupItem, GlassCard, GlassTabs,
} from "@/components/liquid-glass";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import { DetailHeader } from "@/Detail";
import { android, intervals, request } from "@/proxy";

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
  if (entry) return (
    <section className="page">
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
    <section className="page settings">
      <PageTitle>设置</PageTitle>
      {sections.map(({ title, items }) => (
        <div key={title} className="block-section">
          <h2 className="pl-3 text-muted">{title}</h2>
          <GlassButtonGroup
            orientation="vertical" aria-label={title}
            size="lg" material="tinted" className="w-full bg-white text-ink"
          >
            {items.map(({ id, label, Icon }) => (
              <div key={id} className="settings-row">
                <GlassButtonGroupItem
                  className="w-full gap-3! px-3! text-base! font-medium"
                  aria-label={label}
                  onClick={() => open(id)}
                >
                  <Icon aria-hidden />
                  <span className="flex-1 text-left">{label}</span>
                  {id === "language" && <span className="text-sm text-muted">简体中文</span>}
                  {id === "language"
                    ? <ChevronsUpDown aria-hidden className="text-muted" />
                    : <ChevronRight aria-hidden className="text-muted" />}
                </GlassButtonGroupItem>
              </div>
            ))}
          </GlassButtonGroup>
        </div>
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
    <div className="about">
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
  return (
    <div className="block-section">
      <div className="grid pb-3 [&_[data-theme]]:justify-between">
        <Switch
          theme="light"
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
          highlightClassName="bg-white shadow-sm"
          onValueChange={setInterval}
        />
      </div>
      <p className="hint">离开主页后暂停流量刷新，不影响 VPN 连接。</p>
    </div>
  );
}
