import { useEffect, useRef, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Database, FileCode2, RefreshCw, Waypoints } from "lucide-react";
import { GlassButton } from "@/components/liquid-glass";
import { Choices, ConfirmAction, Note } from "@/SettingControls";
import { android, request, type ProxyClient } from "@/proxy";
import { t } from "@/locale";
import LatticeLoader from "@/components/LatticeLoader";

type Resource = { name: string; kind: "Proxy" | "Rule"; count: number; remote: boolean };
type Geo = { name: string; installed: boolean; matches: boolean; size: number; date: number };
type Inventory = { providers: Resource[]; geo: Geo[] };
type Day = { date: string; up: number; down: number };

function bytes(n: number) {
  const i = n > 0 ? Math.min(4, Math.floor(Math.log(n) / Math.log(1024))) : 0;
  return Number((n / 1024 ** i).toFixed(i ? 2 : 0)) + " " + ["B", "KB", "MB", "GB", "TB"][i];
}

export function Resources({ client }: { client: ProxyClient }) {
  const { status, reload } = client;
  const [items, setItems] = useState<Inventory>();
  const [pending, setPending] = useState("");
  const [feedback, setFeedback] = useState("");
  const [retry, setRetry] = useState(0);
  const running = status.phase === "running";
  const locked = !!pending || client.locked;
  useEffect(() => {
    if (!android) return;
    let active = true;
    setFeedback("");
    setItems(undefined);
    void request<Inventory>({ action: "resources" }).then(result => {
      if (active) setItems(result);
    }).catch(() => { if (active) setFeedback(t("无法读取资源。", "Could not read resources.")); });
    return () => { active = false; };
  }, [status.profile?.id, running, retry]);

  async function refresh(kind: Resource["kind"] | "Geo" | "DNS", name: string) {
    if (locked) return;
    setPending(kind + name);
    setFeedback("");
    try {
      setItems(await request<Inventory>({ action: "updateResource", kind, name }));
      if (kind === "Proxy") await reload();
      setFeedback(kind === "DNS" ? t("已清除 DNS 缓存。", "DNS cache cleared.") : name + t(" 已更新", " updated"));
    } catch {
      setFeedback(t("更新失败，请检查当前连接和配置。", "Update failed. Check the connection and profile."));
    } finally { setPending(""); }
  }
  if (!android) return <Note message={t("请在 Android 应用中管理资源。", "Manage resources on Android.")} />;
  if (!items) return <Note message={feedback || t("正在校验资源…", "Checking resources…")} retry={feedback ? () => setRetry(n => n + 1) : undefined} />;
  return <div className="tool-fields" data-stagger="">
    {feedback && <Note message={feedback} />}
    <section className="settings-section">
      <h2>{t("分流数据库", "Routing databases")}</h2>
      <ul className="settings-list">
        {items.geo.map(file => <li className="tool-line" key={file.name}>
          <Database size={19} />
          <div className="min-w-0 flex-1">
            <strong>{file.name}</strong>
            <p className="hint">{!file.installed ? t("应用内置", "Bundled") :
              file.matches ? t("校验通过", "Verified") + " · " + bytes(file.size) : t("与内置版本不同", "Different version")}</p>
            {file.date > 0 && <time>{new Date(file.date).toLocaleString()}</time>}
          </div>
          {status.profile && <ConfirmAction label={t("恢复", "Restore")} title={t("恢复内置资源？", "Restore bundled file?")}
            disabled={running || locked} description={t("将替换当前配置使用的 ", "Replace the active profile’s ") + file.name}
            onConfirm={() => void refresh("Geo", file.name)} />}
        </li>)}
      </ul>
      <p className="hint mt-2">{t("导入时会为每份配置安装独立副本。断开代理后可恢复内置版本。", "Each profile has its own copy. Disconnect to restore the bundled version.")}</p>
    </section>
    <section className="settings-section">
      <h2>{t("节点与规则提供器", "Proxy and rule providers")}</h2>
      {!running ? <Note message={t("启动代理后可查看和更新提供器。", "Connect to manage providers.")} /> :
        !items.providers.length ? <Note message={t("当前配置没有使用提供器。", "This profile uses no providers.")} /> :
        <ul className="settings-list">{items.providers.map(item => {
          const Icon = item.kind === "Proxy" ? Waypoints : FileCode2;
          return <li key={item.kind + item.name} className="tool-line">
            <Icon size={19} />
            <div className="min-w-0 flex-1"><strong>{item.name}</strong>
              <p className="hint">{item.kind === "Proxy" ? t("节点", "Proxies") : t("规则", "Rules")} {item.count}</p></div>
            {item.remote ? <GlassButton aria-label={t("更新 ", "Refresh ") + item.name} material="tinted"
              className="bg-ice text-accent" disabled={locked} onClick={() => void refresh(item.kind, item.name)}
              icon={pending === item.kind + item.name ? <LatticeLoader /> : <RefreshCw />} />
              : <span className="hint">{t("内联", "Inline")}</span>}
          </li>;
        })}</ul>}
    </section>
    {running && <GlassButton material="tinted" size="lg" className="bg-glacier text-accent"
      disabled={locked} onClick={() => void refresh("DNS", "")}>{t("清除 DNS 缓存", "Clear DNS cache")}</GlassButton>}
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
  const peak = Math.max(1, ...visible.map(d => d.up + d.down));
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
      <ol className="settings-list">
        {visible.slice().reverse().map(day => <li className="usage-day" key={day.date}>
          <time dateTime={day.date}>{day.date.slice(5).replace("-", "/")}</time>
          <div className="usage-track" aria-hidden>
            <span className="bg-download" style={{ width: day.down / peak * 100 + "%" }} />
            <span className="bg-upload" style={{ width: day.up / peak * 100 + "%" }} />
          </div>
          <span>{bytes(day.up + day.down)}</span>
        </li>)}
      </ol>
    </section>}
    <p className="hint">{t("按本地日期累计经过 VPN 的流量，仅保留近 30 天的字节数。", "Counts VPN traffic by local date. Only byte totals for the past 30 days are kept.")}</p>
    <ConfirmAction title={t("清空流量记录？", "Clear usage history?")} label={t("清空流量记录", "Clear usage history")}
      description={t("将清空全部 30 天的统计，不影响当前代理连接。", "Deletes all 30 days of usage. The VPN stays connected.")}
      onConfirm={() => void fetchDays(true)} />
  </div>;
}
