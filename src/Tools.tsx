import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Database, Download, Globe, RotateCcw } from "lucide-react";
import { SaveActionButton, successDuration } from "@/SaveButton";
import { RequestIcon } from "@/RequestFeedback";
import { GlassCard } from "@/components/liquid-glass";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Item, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Choices, ClearableInput, ConfirmAction, Note, type OverlayState } from "@/SettingControls";
import { TrafficTimeline } from "./TrafficTimeline";
import { android, readWindow, request, type ProxyClient } from "@/proxy";
import { nativeMessage, t } from "@/locale";
import { notifyRequestFailure, withPendingFeedback } from "@/feedback";
import "./usage.css";

type Project = "loyal" | "meta" | "custom";
type ResourceSettings = { source: Project; ipUrl: string; siteUrl: string };
type Inventory = ResourceSettings & {
  geo: { name: string; size: number }[];
  date: number;
  download: boolean;
};
type Day = { date: string; up: number; down: number };
const UsageChart = lazy(() => import("@/UsageChart"));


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

export function Resources({ client, ...overlay }: OverlayState & { client: ProxyClient }) {
  const [items, setItems] = useState<Inventory>();
  const [draft, setDraft] = useState<ResourceSettings>();
  const [pending, setPending] = useState<"download" | "bundled">();
  const [success, setSuccess] = useState<{ download: boolean; showRestore: boolean }>();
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
  // in place until the check mark and the rebound have finished.
  useEffect(() => {
    if (!success) return;
    const timer = window.setTimeout(() => setSuccess(undefined), successDuration);
    return () => window.clearTimeout(timer);
  }, [success]);

  if (!android) return <Note message={t("请在 Android 应用中管理资源。", "Manage resources on Android.")} />;
  if (!items || !draft) return <Note message={feedback || t("正在读取资源…", "Loading resources…")} retry={feedback ? () => setRetry(n => n + 1) : undefined} />;

  const { source } = draft;
  const custom = source === "custom";
  const ipUrl = secureUrl(draft.ipUrl);
  const siteUrl = secureUrl(draft.siteUrl);
  const invalid = custom && (!ipUrl || !siteUrl);
  const current = projects.find(p => p.value === items.source)?.label;
  const canRestore = source !== items.source || items.download;
  const proxyHint = client.status.phase !== "running"
    ? t("在线更新资源前，请先在主页启动代理。", "Start the proxy on Home before downloading resources.")
    : client.status.mode === "direct"
      ? t("当前为直连模式，请先切换到规则或全局模式。", "Switch from Direct to Rule or Global mode first.")
      : "";

  function edit(next: ResourceSettings) {
    // Only the first edit after a result resets the glass action. Resetting it
    // on every character schedules an extra update during rapid text input.
    if (success || feedback) {
      setRevision(n => n + 1);
      setSuccess(undefined);
      setFeedback("");
    }
    setDraft(next);
  }

  async function apply(download: boolean) {
    setPending(download ? "download" : "bundled");
    setSuccess(undefined);
    setFeedback("");
    try {
      const result = await withPendingFeedback(request<Inventory>({
        action: "updateResource", kind: "Geo", options: { source, ipUrl, siteUrl, download },
      }).finally(client.reload));
      if (!panel.current || panel.current.closest("[inert]")) return;
      setSuccess({ download, showRestore: canRestore });
      setItems(result);
      setDraft(result);
    } catch (error) {
      const message = typeof error === "string" ? nativeMessage(error) : t("资源更新失败，请检查链接和文件格式。",
        "Update failed. Check the URLs and file formats.");
      setFeedback(message);
      notifyRequestFailure(message);
      if (custom) throw error; // The glass save action needs a rejection to reset.
    } finally {
      setPending(undefined);
    }
  }

  function resourceAction(download: boolean) {
    const working = pending === (download ? "download" : "bundled");
    const done = success?.download === download;
    const label = download ? t("更新到最新版本", "Download latest")
      : source === items?.source ? t("恢复内置版本", "Restore bundled") : t("使用内置版本", "Use bundled files");
    return <Button size="lg" variant={download ? "default" : "outline"} className="resource-action"
      disabled={locked || done || (download && !!proxyHint)} aria-busy={working} aria-live="polite" onClick={() => void apply(download)}>
      <RequestIcon state={working ? "pending" : done ? "success" : "idle"}>
        {download ? <Download data-icon="inline-start" /> : <RotateCcw data-icon="inline-start" />}
      </RequestIcon>
      {working ? (download ? t("正在下载并校验", "Downloading") : t("正在应用", "Applying"))
        : done ? (download ? t("资源已更新", "Updated") : t("已启用内置版本", "Bundled files active")) : label}
    </Button>;
  }

  return <FieldGroup ref={panel} className="tool-fields" data-stagger="" aria-busy={!!pending}>
    <section className="settings-section">
      <h2>{t("当前资源", "Active databases")}</h2>
      <ItemGroup className="settings-list">
        {items.geo.map(file => <Item role="listitem" size="sm" className="tool-line" key={file.name}>
          <ItemMedia>{file.name === "GeoIP.dat" ? <Globe size={19} aria-hidden /> : <Database size={19} aria-hidden />}</ItemMedia>
          <ItemTitle className="flex-1">{file.name}</ItemTitle>
          <span className="text-sm text-muted tabular-nums">{bytes(file.size)}</span>
        </Item>)}
      </ItemGroup>
      <p className="hint mt-2">{current} · {items.date ? new Date(items.date).toLocaleString() : t("内置版本", "Bundled")}</p>
    </section>
    <FieldGroup className="tool-field">
      <Field data-disabled={locked}>
        <FieldLabel htmlFor="resource-source">{t("资源来源", "Source")}</FieldLabel>
        <Select {...overlay} value={source} disabled={locked} onValueChange={next => {
          if (next === "custom" || next === "meta" || next === "loyal") edit({ ...draft, source: next });
        }}>
          <SelectTrigger id="resource-source" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent className="settings-popup" position="popper" collisionPadding={12}>
            <SelectGroup>
              {projects.map(project => <SelectItem key={project.value} value={project.value}>{project.label}</SelectItem>)}
            </SelectGroup>
          </SelectContent>
        </Select>
      </Field>
      {custom && (["ipUrl", "siteUrl"] as const).map(key => {
        const label = key === "ipUrl" ? "GeoIP.dat" : "GeoSite.dat";
        const id = "resource-" + key;
        const invalidField = !secureUrl(draft[key]);
        return <Field key={key} data-invalid={invalidField} data-disabled={locked}>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <ClearableInput id={id} aria-invalid={invalidField} aria-describedby="resource-hint"
            type="url" inputMode="url" autoCapitalize="none" autoComplete="off"
            clearLabel={t("清空链接", "Clear URL")} disabled={locked} value={draft[key]} placeholder="https://"
            onValueChange={value => edit({ ...draft, [key]: value })} />
        </Field>;
      })}
      <FieldDescription id="resource-hint">{invalid ? t("请填写两个有效的 HTTPS 直链。", "Enter two direct HTTPS URLs.")
        : t("所有配置共用这两份数据库。更新后会自动重启正在运行的代理。",
          "All profiles share these databases. Applying changes restarts an active connection.")}</FieldDescription>
      <FieldDescription>{proxyHint || t("在线下载使用 GLOBAL 选中的代理节点，失败时不会改用直连。",
        "Downloads use the proxy selected in GLOBAL and never fall back to a direct connection.")}</FieldDescription>
      {custom ? <SaveActionButton material="tinted" size="lg" className="w-full justify-center bg-glacier text-accent"
        disabled={client.locked || invalid || !!proxyHint} onAction={() => apply(true)} icon={<Download />}
        pendingLabel={t("正在下载并校验", "Downloading")} successLabel={t("资源已更新", "Updated")}
        resetKey={revision} resetAfter={successDuration}>
        {t("下载并保存", "Download and save")}
      </SaveActionButton> : <>
        {(success?.showRestore ?? canRestore) && resourceAction(false)}
        {resourceAction(true)}
      </>}
      {feedback && <Note message={feedback} />}
    </FieldGroup>
  </FieldGroup>;
}

export function Usage({ running, ...overlay }: OverlayState & { running: boolean }) {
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
    {running && <TrafficTimeline t={t} call={readWindow}>
      <Button variant="outline" size="lg" type="button" className="timeline-toggle">{t("流量时间轴", "Traffic timeline")}</Button>
    </TrafficTimeline>}
    <Choices label={t("统计周期", "Period")} value={period} onChange={setPeriod}
      choices={[["1", t("今天", "Today")], ["7", t("近 7 天", "7 days")], ["30", t("近 30 天", "30 days")]]} />
    <Card className="usage-summary">
      <CardHeader className="px-0">
        <CardTitle role="heading" aria-level={2}>{t("总流量", "Total traffic")}</CardTitle>
        <strong>{bytes(sent + received)}</strong>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-x-6 gap-y-1 px-0">
        <span className="text-download"><ArrowDownLeft size={16} />{t("下载", "Down")} {bytes(received)}</span>
        <span className="text-upload"><ArrowUpRight size={16} />{t("上传", "Up")} {bytes(sent)}</span>
      </CardContent>
    </Card>
    {period !== "1" && (
      <section className="usage-breakdown" aria-label={t("每日使用情况", "Daily usage")}>
        {sent + received > 0 && (
          <GlassCard material="tinted" className="glass-surface usage-chart-card rounded-[22px] bg-ice px-3 py-4">
            <h2>{t("流量趋势", "Traffic trend")}</h2>
            <Suspense fallback={<div className="h-44" aria-hidden />}>
              <UsageChart days={visible} formatBytes={bytes} />
            </Suspense>
          </GlassCard>
        )}
        <GlassCard material="tinted" className="glass-surface usage-list-card rounded-[22px] bg-ice px-3 py-4">
          <h2>{t("每日流量", "Daily totals")}</h2>
          <ItemGroup className="usage-list">
            {visible.slice().reverse().map(day => <Item size="sm" role="listitem" className="usage-day" key={day.date}>
              <time dateTime={day.date}>{day.date.slice(5).replace("-", "/")}</time>
              <span>{bytes(day.up + day.down)}</span>
            </Item>)}
          </ItemGroup>
        </GlassCard>
      </section>
    )}
    <p className="hint">{t("按本地日期累计经过代理的流量，仅保留近 30 天的字节数。", "Counts VPN traffic by local date. Only byte totals for the past 30 days are kept.")}</p>
    <ConfirmAction {...overlay} title={t("清空流量记录？", "Clear usage history?")} label={t("清空流量记录", "Clear usage history")}
      description={t("将清空全部 30 天的统计，不影响当前代理连接。", "Deletes all 30 days of usage. The VPN stays connected.")}
      onConfirm={() => void fetchDays(true)} />
  </div>;
}
