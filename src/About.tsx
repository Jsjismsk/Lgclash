import { useState, type MouseEvent, type ReactNode } from "react";
import { ArrowUpRight, Download, LoaderCircle, RefreshCw } from "lucide-react";
import { version } from "../package.json";
import appIcon from "@/assets/icon.webp";
import { GlassButton, GlassCard } from "@/components/liquid-glass";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import { LogoLoop } from "@/components/LogoLoop";
import type { AppUpdates } from "@/appUpdates";
import { t } from "@/locale";
import { android, request } from "@/proxy";
import { useAppearance } from "@/theme/appearance";
import repositories from "@/repositories.json";

// Local, single-ink marks share a 32-unit grid in the loop and the link cards.
function mark(shapes: ReactNode) {
  return <svg viewBox="0 0 32 32" width="1em" height="1em" aria-hidden="true"
    fill="currentColor" strokeLinecap="round" strokeLinejoin="round">{shapes}</svg>;
}

const projects = [
  {
    title: "Concord", repository: repositories.concord,
    node: mark(<>
      <path d="M5 18 14 7a5.7 5.7 0 0 1 9 7L12 27" fill="none" stroke="currentColor" strokeWidth="3.6" />
      <path d="M27 14 18 25a5.7 5.7 0 0 1-9-7L20 5" fill="none" stroke="currentColor" strokeWidth="3.6" />
    </>),
  },
  {
    title: "Mihomo", repository: repositories.mihomo,
    node: mark(<>
      <path fillRule="evenodd" d="M2 5q0-2 2-1l7 4a24 24 0 0 1 10 0l7-4q2-1 2 1v15H18l-2 3-2-3H2ZM7 13l1 3 5 1-1-3zm18 0-1 3-5 1 1-3Z" />
      <path stroke="currentColor" strokeWidth="2" d="M3 23h7m0 2-7 3m19-5h7m-7 2 7 3" />
    </>),
  },
  {
    title: "FlClash", repository: repositories.flclash,
    node: mark(<path stroke="currentColor" strokeWidth="6.4" d="M7 13 24 3.2M11 21l9-5.2M16 28.6h.1" />),
  },
  {
    title: "React", repository: repositories.react,
    node: mark(<>
      <circle cx="16" cy="16" r="2.65" />
      {[0, 60, 120].map(angle => <ellipse key={angle} cx="16" cy="16" rx="15" ry="5.7"
        transform={`rotate(${angle} 16 16)`} fill="none" stroke="currentColor" strokeWidth="1.55" />)}
    </>),
  },
  {
    title: "Tauri", repository: repositories.tauri,
    node: mark(<>
      <path stroke="currentColor" fill="none" strokeWidth="3.2"
        d="M11 6a9 9 0 1 1 6.8 14M21 26a9 9 0 1 1-6.8-14" />
      <circle cx="19" cy="11" r="3" /><circle cx="13" cy="21" r="3" />
    </>),
  },
  {
    title: "Vite", repository: repositories.vite,
    node: mark(<>
      <path opacity=".55" d="M1.3 6.7Q.5 5 2.5 5L16 7l13.5-2q2 0 1.2 1.7L17 30q-1 1.6-2 0Z" />
      <path d="M12 3.5 23 1l-2 8 3-1-11 18 2-11-5 1Z" />
    </>),
  },
  {
    title: "Tailwind CSS", repository: repositories.tailwind,
    node: mark(<path d="M16 6q-6 0-8 6 3-3 7-1c3 1.5 4 5 10 5q6 0 7-6-3 3-7 1C22 9.5 21 6 16 6ZM8 16q-6 0-8 6 3-3 7-1c3 1.5 4 5 10 5q6 0 7-6-3 3-7 1c-3-1.5-4-5-9-5Z" />),
  },
  {
    title: "React Bits", repository: repositories.reactbits,
    node: mark(<>
      <g stroke="currentColor" strokeWidth="2.3" fill="none">
        <path d="M9 21C-7 17 2 10 16 10s23 7 7 11" />
        <path d="M21 7c9-11 8 2 1 13S6 33 8 24m3-17C2-4 3 9 10 20s16 13 14 4" />
      </g>
      <circle cx="10.5" cy="14.5" r="1.45" /><circle cx="21.5" cy="14.5" r="1.45" />
    </>),
  },
  {
    title: "Liquid Glass UI", repository: repositories.glass,
    node: mark(<path fillRule="evenodd" d="M15 2q1-1 2 0C20 7 27 13 27 19a11 11 0 1 1-22 0C5 13 12 7 15 2ZM10 18c-.3 5 2.6 8 7 8 1.8 0 1.8-2.6 0-2.6-3 0-4.6-2-4.4-5.4.1-1.8-2.5-1.8-2.6 0Z" />),
  },
];

const url = (repository: string) => `https://github.com/${repository}`;
const cardOptics = { bevel: .45, shadow: .3, cursorLight: false };
const card = "rounded-2xl bg-ice [&>span[aria-hidden]]:opacity-25";

function Address({ repository }: { repository: string }) {
  return <span className="min-w-0 flex-1 wrap-anywhere">
    <span className="text-muted">github.com/</span>
    {repository.split("/").map((part, i, parts) =>
      <span className="inline-block max-w-full" key={i}>{part}{i < parts.length - 1 && "/"}</span>)}
  </span>;
}

export function About({ updates }: { updates: AppUpdates }) {
  const [failed, setFailed] = useState("");
  const { prefs } = useAppearance();
  const updating = updates.phase === "checking" || updates.phase === "downloading";
  const updateLabel = updates.phase === "downloading" ? t("正在下载更新…", "Downloading update…")
    : updates.phase === "checking" ? t("正在检查更新…", "Checking for updates…")
      : t("检查更新", "Check for updates");
  const related = t("相关项目与技术", "Projects & technologies");
  const link = (repository: string) => ({
    href: url(repository),
    target: "_blank",
    rel: "noopener noreferrer",
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      if (!android) return;
      event.preventDefault();
      setFailed("");
      void request({ action: "openRepository", repository }).catch(() => setFailed(repository));
    },
  });
  const error = (repository: string) => failed === repository &&
    <p className="hint px-2" role="alert">{t("无法打开浏览器，请复制链接。", "Couldn’t open the browser. Copy this link.")}{" "}
      <span className="select-text">{url(repository)}</span>
    </p>;

  return <div className="about" data-stagger="">
    <div className="@container grid grid-cols-1 justify-items-center gap-2 pb-2 text-center">
      <img src={appIcon} width="88" height="88" alt="" />
      <h2 className="text-xl">Lgclash</h2>
      <p className="hint">Android {version} · Concord · b7828ab</p>
      <div className="mt-1 flex flex-wrap justify-center gap-2">
        <GlassButton asChild material="tinted" className="bg-glacier text-accent" icon={<ArrowUpRight />}>
          <a {...link(repositories.lscla)} aria-label={t("在 GitHub 上查看项目", "Open project on GitHub")}>
            <span><span className="hidden @min-[20em]:inline">github.com/</span>{repositories.lscla}</span>
          </a>
        </GlassButton>
        {android && <GlassButton material="tinted" className="bg-glacier text-accent"
          icon={updating ? <LoaderCircle className="motion-safe:animate-spin" /> : <RefreshCw />}
          disabled={updating || updates.installing} onClick={() => void updates.check(true)}>
          {updateLabel}
        </GlassButton>}
      </div>
      {error(repositories.lscla)}
      {android && updates.phase === "latest" &&
        <p className="hint" role="status">{t("当前已是最新版本", "You’re up to date")}</p>}
    </div>
    {android && <GlassCard material="tinted" optics={cardOptics} className={`${card} grid gap-3 p-4`}>
      <Switch label={t("自动检查并下载更新", "Automatically check for and download updates")}
        description={t("应用运行时检查 GitHub 发布，下载后提示安装。", "Check GitHub while the app is open and prompt after downloading.")}
        labelSide="left" color={prefs.colors[0]} checked={updates.automatic} onChange={updates.changeAutomatic} />
      {updates.ready && <div className="grid justify-items-start gap-2">
        <GlassButton material="tinted" className="bg-glacier text-accent" icon={<Download />}
          disabled={updates.installing} onClick={() => void updates.install(updates.ready)}>
          {t(`安装 v${updates.ready}`, `Install v${updates.ready}`)}
        </GlassButton>
        {updates.needsPermission && <p className="hint" role="status">
          {t("请先允许 Lgclash 安装应用，返回后再点安装。", "Allow Lgclash to install apps, then come back and tap Install again.")}
        </p>}
      </div>}
    </GlassCard>}
    <GlassCard material="tinted" optics={cardOptics} className={`${card} p-4 text-sm leading-relaxed`}>
      {t("代理在本机运行。订阅链接和配置保存在应用私有目录，删除配置时一并清除。", "The VPN runs on this device. Removing a profile also deletes its link and configuration from app storage.")}
    </GlassCard>
    <h2 className="mt-3 px-1">{related}</h2>
    <div className="text-accent">
      <LogoLoop logos={projects} ariaLabel={related} speed={28} logoHeight={32} gap={28} />
    </div>
    <ul className="grid min-w-0 grid-cols-1 gap-3" data-stagger="">
      {projects.map(({ repository, node, title }) => (
        <li key={repository}>
          <GlassCard material="tinted" optics={cardOptics} className={card}>
            <a {...link(repository)} className="flex min-h-14 items-center gap-3 rounded-[inherit] px-4 py-3 text-sm active:text-accent"
              aria-label={`${title} · ${url(repository)}`}>
              <span className="shrink-0 text-xl text-accent">{node}</span>
              <Address repository={repository} />
              <ArrowUpRight size={17} aria-hidden className="text-muted" />
            </a>
          </GlassCard>
          {error(repository)}
        </li>
      ))}
    </ul>
  </div>;
}
