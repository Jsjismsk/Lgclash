import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Database, Download, Globe, RotateCcw } from "lucide-react";
import { GlassActionButton } from "@/components/liquid-glass";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { Choices, ConfirmAction, Note } from "@/SettingControls";
import { android, request, type ProxyClient } from "@/proxy";
import { nativeMessage, t } from "@/locale";
import { notifyRequestFailure, notifySaved, withPendingFeedback } from "@/feedback";

type Project = "loyal" | "meta" | "custom";
type ResourceSettings = { source: Project; ipUrl: string; siteUrl: string };
type Inventory = ResourceSettings & {
  geo: { name: string; size: number }[];
  date: number;
  download: boolean;
};
type Day = { date: string; up: number; down: number };
const UsageChart = lazy(() => import("@/UsageChart"));
const resultDuration = 1600;

function bytes(n: number) {
  const i = n > 0 ? Math.min(4, Math.floor(Math.log(n) / Math.log(1024))) : 0;
  return Number((n / 1024 ** i).toFixed(i ? 2 : 0)) + " " + ["B", "KB", "MB", "GB", "TB"][i];
}

function secureUrl(value: string) {
  try {
    const url = new URL(value.trim());
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch { /* Invalid URLs stay editable in the form. */ }
  return "";
}

export function Resources({ client }: { client: ProxyClient }) {
  const [items, setItems] = useState<Inventory>();
  const [draft, setDraft] = useState<ResourceSettings>();
  const [pending, setPending] = useState<"download" | "bundled">();
  const [showRestore, setShowRestore] = useState<boolean>();
  const [revision, setRevision] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const [feedback, setFeedback] = useState("");
  const [retry, setRetry] = useState(0);
  const locked = !!pending || client.locked;
  const projects = [
    { value: "meta", label: "MetaCubeX / meta-rules-dat" },
    { value: "loyal", label: "Loyalsoldier / v2ray-rules-dat" },
    { value: "custom", label: t("自定义链接", "Custom URLs") },
  ];

  useEffect(() => {
    if (!android) return;
    let active = true;
    setFeedback("");
    void request<Inventory>({ action: "resources" }).then(result => {
      if (active) {
        setItems(result);
        setDraft(result);
      }
    }).catch(() => { if (active) setFeedback(t("无法读取资源。", "Could not read resources.")); });
    return () => { active = false; };
  }, [retry]);

  // A successful update can add or remove the restore button. Keep both actions
  // in place until the check mark and the glass rebound have finished.
  useEffect(() => {
    if (showRestore === undefined) return;
    const timer = window.setTimeout(() => setShowRestore(undefined), resultDuration);
    return () => window.clearTimeout(timer);
  }, [showRestore]);

  if (!android) return <Note message={t("请在 Android 应用中管理资源。", "Manage resources on Android.")} />;
  if (!items || !draft) return <Note message={feedback || t("正在读取资源…", "Loading resources…")} retry={feedback ? () => setRetry(n => n + 1) : undefined} />;

  const { source } = draft;
  const custom = source === "custom";
  const ipUrl = secureUrl(draft.ipUrl);
  const siteUrl = secureUrl(draft.siteUrl);
  const invalid = custom && (!ipUrl || !siteUrl);
  const current = projects.find(p => p.value === items.source)?.label;
  const canRestore = source !== items.source || items.download;

  function edit(next: ResourceSettings) {
    setRevision(n => n + 1);
    setShowRestore(undefined);
    setFeedback("");
    setDraft(next);
  }

  async function apply(download: boolean) {
    setPending(download ? "download" : "bundled");
    setShowRestore(undefined);
    setFeedback("");
    try {
      const result = await withPendingFeedback(request<Inventory>({
        action: "updateResource", kind: "Geo", options: { source, ipUrl, siteUrl, download },
      }).finally(client.reload));
      if (!panel.current || panel.current.closest("[inert]")) {
        notifySaved(t("分流数据库已更新", "Routing databases updated"));
        return;
      }
      setShowRestore(canRestore);
      setItems(result);
      setDraft(result);
    } catch (error) {
      const message = typeof error === "string" ? nativeMessage(error) : t("资源更新失败，请检查链接和文件格式。",
        "Update failed. Check the URLs and file formats.");
      setFeedback(message);
      notifyRequestFailure(message);
      throw error;
    } finally {
      setPending(undefined);
    }
  }

  return <div ref={panel} className="tool-fields" data-stagger="" aria-busy={!!pending}>
    <section className="settings-section">
      <h2>{t("当前资源", "Active databases")}</h2>
      <ul className="settings-list">
        {items.geo.map(file => <li className="tool-line" key={file.name}>
          {file.name === "GeoIP.dat" ? <Globe size={19} aria-hidden /> : <Database size={19} aria-hidden />}
          <strong className="flex-1">{file.name}</strong>
          <span className="text-sm text-muted tabular-nums">{bytes(file.size)}</span>
        </li>)}
      </ul>
      <p className="hint mt-2">{current} · {items.date ? new Date(items.date).toLocaleString() : t("内置版本", "Bundled")}</p>
    </section>
    <section className="tool-field">
      <GlassSelect className="w-full!" label={t("资源来源", "Source")} value={source} options={projects}
        disabled={locked} onValueChange={next => {
          if (next === "custom" || next === "meta" || next === "loyal") {
            edit({ ...draft, source: next });
          }
        }} />
      {custom && (["ipUrl", "siteUrl"] as const).map(key => {
        const label = key === "ipUrl" ? "GeoIP.dat" : "GeoSite.dat";
        const id = "resource-" + key;
        const invalidField = !secureUrl(draft[key]);
        return <div className="tool-field" key={key}>
          <label className="text-sm font-medium" htmlFor={id}>{label}</label>
          <GlassInput id={id} aria-label={label} aria-invalid={invalidField} material="tinted"
            className="w-full bg-ice text-ink" type="url" inputMode="url" autoCapitalize="none" autoComplete="off"
            clearLabel={t("清空链接", "Clear URL")} disabled={locked} value={draft[key]} placeholder="https://"
            onValueChange={value => edit({ ...draft, [key]: value })} />
        </div>;
      })}
      <p className="hint">{invalid ? t("请填写两个有效的 HTTPS 直链。", "Enter two direct HTTPS URLs.")
        : t("所有配置共用这两份数据库。更新后会自动重启正在运行的代理。",
          "All profiles share these databases. Applying changes restarts an active connection.")}</p>
      {!custom && (showRestore ?? canRestore) && <GlassActionButton material="tinted" size="lg"
        className="w-full justify-center bg-ice text-accent" icon={<RotateCcw />}
        disabled={client.locked || pending === "download"} onAction={() => apply(false)}
        pendingLabel={t("正在应用", "Applying")} successLabel={t("已启用内置版本", "Bundled files active")}
        resetKey={revision} resetAfter={resultDuration}>
        {source === items.source ? t("恢复内置版本", "Restore bundled") : t("使用内置版本", "Use bundled files")}
      </GlassActionButton>}
      <GlassActionButton material="tinted" size="lg" className="w-full justify-center bg-glacier text-accent"
        disabled={client.locked || pending === "bundled" || invalid} onAction={() => apply(true)} icon={<Download />}
        pendingLabel={t("正在下载并校验", "Downloading")} successLabel={t("资源已更新", "Updated")}
        resetKey={revision} resetAfter={resultDuration}>
        {custom ? t("下载并保存", "Download and save") : t("更新到最新版本", "Download latest")}
      </GlassActionButton>
      {feedback && <Note message={feedback} />}
    </section>
  </div>;
}

export function Usage({ running }: { running: boolean }) {
  const [period, setPeriod] = useState("7");
  const [days, setDays] = useState<Day[]>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const revision = useRef(0);
  async function fetchDays(clear = false) {
    const ticket = ++revision.current;
    try {
      const result = await request<{ days: Day[] }>({ action: "usage", clear });
      if (ticket === revision.current) {
        setDays(result.days);
        setError(false);
      }
    } catch { if (ticket === revision.current) setError(true); }
  }
  useEffect(() => {
    if (!android) return;
    let active = true;
    let timer: number;
    let reading = false;
    async function sample() {
      if (document.hidden || reading || !active) return;
      reading = true;
      await fetchDays();
      reading = false;
      if (active && running && !document.hidden) timer = window.setTimeout(sample, 4000);
    }
    function resume() {
      if (document.hidden) return;
      clearTimeout(timer);
      void sample();
    }
    void sample();
    document.addEventListener("visibilitychange", resume);
    return () => {
      active = false;
      revision.current++;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [running, retry]);
  if (!android) return <Note message={t("请在 Android 应用中查看流量。", "View usage on Android.")} />;
  if (error) return <Note message={t("无法读取流量记录。", "Could not load usage.")} retry={() => setRetry(n => n + 1)} />;
  if (!days) return <Note message={t("正在读取…", "Loading…")} />;
  const visible = days.slice(-Number(period));
  const sent = visible.reduce((sum, d) => sum + d.up, 0);
  const received = visible.reduce((sum, d) => sum + d.down, 0);
  return <div className="tool-fields" data-stagger="">
    <Choices label={t("统计周期", "Period")} value={period} onChange={setPeriod}
      choices={[["1", t("今天", "Today")], ["7", t("近 7 天", "7 days")], ["30", t("近 30 天", "30 days")]]} />
    <div className="usage-summary">
      <h2>{t("总流量", "Total traffic")}</h2>
      <strong>{bytes(sent + received)}</strong>
      <div className="flex flex-wrap gap-x-6 gap-y-1">
        <span className="text-download"><ArrowDownLeft size={16} />{t("下载", "Down")} {bytes(received)}</span>
        <span className="text-upload"><ArrowUpRight size={16} />{t("上传", "Up")} {bytes(sent)}</span>
      </div>
    </div>
    {period !== "1" && <section className="settings-section">
      <h2>{t("每日使用情况", "Daily usage")}</h2>
      {sent + received > 0 && <Suspense fallback={<div className="h-44" aria-hidden />}>
        <UsageChart days={visible} formatBytes={bytes} />
      </Suspense>}
      <ol className="settings-list">
        {visible.slice().reverse().map(day => <li className="usage-day" key={day.date}>
          <time dateTime={day.date}>{day.date.slice(5).replace("-", "/")}</time>
          <span>{bytes(day.up + day.down)}</span>
        </li>)}
      </ol>
    </section>}
    <p className="hint">{t("按本地日期累计经过代理的流量，仅保留近 30 天的字节数。", "Counts VPN traffic by local date. Only byte totals for the past 30 days are kept.")}</p>
    <ConfirmAction title={t("清空流量记录？", "Clear usage history?")} label={t("清空流量记录", "Clear usage history")}
      description={t("将清空全部 30 天的统计，不影响当前代理连接。", "Deletes all 30 days of usage. The VPN stays connected.")}
      onConfirm={() => void fetchDays(true)} />
  </div>;
}
