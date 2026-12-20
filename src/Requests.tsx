import { t } from "@/locale";
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Activity, ArrowDownWideNarrow, ArrowUpNarrowWide, AppWindow, ArrowUpToLine, ChartNoAxesColumn, ChevronRight, Globe2, Pause, Play, Search, Trash2, Unplug, X } from "lucide-react";
import { DnsCacheButton } from "@/DnsCacheButton";
import { DetailHeader } from "@/Detail";
import { android, request, type RequestKind } from "@/proxy";
import { breakdown, canonicalHost, meanDuration, type BreakdownOrder } from "@/connectionInsights";
import { notifyRequestFailure } from "@/feedback";
import { useRequestLog, type RequestEntry } from "@/requestLog";
import { useAppearance } from "@/theme/appearance";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { GlassButtonGroupItem, GlassButtonGroupSeparator } from "@/components/liquid-glass";
import { HeaderButtonGroup } from "@/Toolbar";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { compareTraffic, trafficValue, type TrafficOrder } from "@/connectionRates";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Choices, ClearableInput } from "@/SettingControls";
import { Item } from "@/components/ui/item";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FlowWatch } from "./experience/FlowWatch";
import "./requests.css";

function statusText(status: string) {
  switch (status) {
    case "active": return t("已连接", "Active");
    case "closed": return t("已结束", "Closed");
    case "failed": return t("连接失败", "Failed");
    case "rejected": return t("已拒绝", "Rejected");
    default: return status;
  }
}

function failureText(kind?: string) {
  switch (kind) {
    case "dns": return t("DNS 解析失败", "DNS lookup failed");
    case "handshake": return t("握手失败", "Handshake failed");
    case "timeout": return t("连接超时", "Connection timed out");
    case "refused": return t("连接被拒绝", "Connection refused");
    case "unreachable": return t("目标不可达", "Destination unreachable");
    case "other": return t("其他连接错误", "Other connection error");
    default: return kind;
  }
}

function endText(reason?: string) {
  switch (reason) {
    case "failed": return t("建立连接失败", "Connection setup failed");
    case "error": return t("传输错误", "Transfer error");
    case "reset": return t("连接重置", "Connection reset");
    case "timeout": return t("传输超时", "Transfer timed out");
    case "local": return t("本地关闭", "Local side closed");
    case "remote": return t("远端关闭", "Remote side closed");
    case "finished": return t("正常结束", "Finished normally");
    case "core": return t("由内核关闭", "Closed by the core");
    default: return reason;
  }
}

function matchedRule(item: RequestEntry) {
  return [item.rule, item.ruleDetail].filter(Boolean).join(", ");
}

const clock = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
const date = new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit" });
const noRows: RequestEntry[] = [];

function state(item: RequestEntry) {
  const exit = item.chains?.[item.chains.length - 1];
  if (item.status !== "failed" && (exit === "REJECT" || exit === "REJECT-DROP")) return "rejected";
  return item.status;
}

function duration(ms: number) {
  return ms === 0 ? "< 1 ms" : ms + " ms";
}

function bytes(value: number) {
  if (value < 1024) return value + " B";
  const unit = Math.min(3, Math.floor(Math.log(value) / Math.log(1024)));
  return (value / 1024 ** unit).toFixed(1) + " " + ["B", "KB", "MB", "GB"][unit];
}

function ownerName(item: RequestEntry) {
  if (item.app?.name) return item.app.name;
  if (item.ownerPending) return t("正在识别来源…", "Identifying source…");
  if (!item.uid) return item.source || t("未获取 UID", "UID unavailable");
  const uid = "UID " + item.uid;
  if (item.ownerReason === "system") return t("系统 · ", "System · ") + uid;
  if (item.ownerReason === "shared") return t("共享 ", "Shared ") + uid;
  return uid;
}

function ownerNote(item: RequestEntry) {
  if (item.app) return item.app.packageName;
  if (item.ownerPending) return;
  if (!item.uid) return item.queryType
    ? t("这条 DNS 记录尚无可确认的关联应用。", "No app could be associated with this DNS record.")
    : t("Android 未提供此连接的 UID。", "Android did not report a UID for this socket.");
  switch (item.ownerReason) {
    case "system": return item.queryType
      ? t("系统可能代应用发起查询，无法确定具体应用。", "Android may have queried on behalf of an app. The original app is unknown.")
      : t("Android 返回了系统 UID。", "Android reported a system UID.");
    case "shared": return t("多个应用共享此 UID，无法确定具体应用。", "This UID is shared, so the individual app is unknown.");
    case "unavailable": return t("无法获取此 UID 对应的应用信息。", "No app information is available for this UID.");
  }
}

function matches(row: RequestEntry, text: string) {
  return [ownerName(row), row.app?.packageName, row.uid ? "UID " + row.uid : undefined, row.host,
    row.network, row.source, row.destination, row.remoteDestination, matchedRule(row), row.status, statusText(state(row)),
    row.failureKind, failureText(row.failureKind), row.failureMessage, row.endReason, endText(row.endReason), row.endMessage,
    row.queryType, row.fakeIp, ...(row.chains ?? []), ...(row.answers ?? []), ...(row.aliases ?? [])]
    .some(value => value?.toLowerCase().includes(text));
}

function dnsAnswers(item: RequestEntry, separator: string) {
  if (!item.fakeIp) return item.answers?.join(separator) || t("无记录", "No records");
  const addresses = item.answers?.filter(ip => ip !== item.fakeIp);
  if (addresses?.length) return addresses.join(separator);
  switch (item.lookup) {
    case "pending": return t("等待补查结果…", "Supplementary lookup pending…");
    case "empty": return t("补查未返回 IP", "No IP from supplementary lookup");
    case "failed": return t("补查失败", "Supplementary lookup failed");
    case "timeout": return t("补查超时", "Supplementary lookup timed out");
    default: return t("未记录补查结果", "No supplementary result recorded");
  }
}

function AppIcon({ item }: { item: RequestEntry }) {
  const icon = item.app?.icon;
  const Fallback = item.queryType ? Globe2 : AppWindow;
  return (
    <span className="request-icon" aria-hidden>
      {icon?.startsWith("data:image/png;base64,")
        ? <img src={icon} alt="" decoding="async" width={34} height={34} />
        : <Fallback size={20} strokeWidth={1.7} />}
    </span>
  );
}

type GroupBy = "host" | "app" | "rule" | "outbound" | "query" | "response";
type DrillDown = { group: GroupBy; key: string; label: string };
type QuickFilter = "all" | "active" | "issues" | "closed" | "slow" | "ipv6";

function issue(item: RequestEntry) {
  if (item.queryType) return item.status !== "NOERROR";
  const status = state(item);
  return status === "failed" || status === "rejected";
}

function quickMatch(item: RequestEntry, filter: QuickFilter) {
  switch (filter) {
    case "all": return true;
    case "active": return state(item) === "active";
    case "issues": return issue(item);
    case "closed": return state(item) === "closed";
    case "slow": return (item.duration ?? 0) >= 250;
    case "ipv6": return item.queryType === "AAAA";
  }
}

function groupKey(item: RequestEntry, group: GroupBy) {
  switch (group) {
    case "host": return canonicalHost(item.host);
    case "app": return item.uid ? String(item.uid) : "";
    case "query": return item.queryType ?? "";
    case "response": return item.status;
    case "rule": return matchedRule(item);
    case "outbound": return item.chains?.[item.chains.length - 1] ?? "";
  }
}

function RequestBreakdown({ rows, dns, drill }: {
  rows: RequestEntry[]; dns: boolean; drill: (focus: DrillDown) => void;
}) {
  const [group, setGroup] = useState<GroupBy>("host");
  const [order, setOrder] = useState<BreakdownOrder>(dns ? "count" : "traffic");
  const choices: [GroupBy, string][] = [["host", t("目标", "Host")], ["app", t("应用", "App")]];
  if (dns) choices.push(["query", t("类型", "Type")], ["response", t("返回码", "RCODE")]);
  else choices.push(["rule", t("规则", "Rule")], ["outbound", t("出口", "Exit")]);
  const { ranked, total } = useMemo(() => breakdown(rows, item => groupKey(item, group), item => ({
    upload: item.upload, download: item.download, failed: issue(item), duration: dns ? item.duration : undefined,
  }), order), [rows, group, order, dns]);
  const apps = new Map(rows.filter(row => row.uid).map(row => [String(row.uid), ownerName(row)]));
  const traffic = total.download + total.upload;
  const mean = meanDuration(total);
  return <>
    <DialogHeader>
      <DialogTitle>{dns ? t("DNS 分析", "DNS insights") : t("连接分析", "Connection insights")}</DialogTitle>
      <DialogDescription>
        {t(`当前筛选 ${total.count} 条 · 异常 ${total.failures} 条`, `${total.count} matching · ${total.failures} issues`)}
        {dns ? mean != null && t(` · 平均 ${duration(mean)}`, ` · Avg ${duration(mean)}`) : ` · ${bytes(traffic)}`}
      </DialogDescription>
    </DialogHeader>
    <div className="grid min-w-0 gap-2">
      <Choices label={t("汇总维度", "Group by")} value={group} choices={choices} onChange={setGroup} />
      <Choices<BreakdownOrder> label={t("汇总排序", "Rank by")} value={order} onChange={setOrder}
        choices={[["count", t("按数量", "By count")], dns
          ? ["duration", t("按平均耗时", "By mean time")] : ["traffic", t("按总流量", "By traffic")]]} />
    </div>
    <div key={group + order} className="request-breakdown">
      {ranked.map(row => {
        const label = group === "app" && row.key ? apps.get(row.key) || `UID ${row.key}`
          : row.key || t("未知", "Unknown");
        const flow = row.download + row.upload;
        const average = meanDuration(row);
        const percent = order === "traffic" && traffic > 0 ? 100 * flow / traffic : 100 * row.count / total.count;
        return <Button key={row.key} type="button" variant="ghost" onClick={() => drill({ group, key: row.key, label })}>
          <span className="min-w-0 grid gap-1 text-left">
            <span className="truncate">{label}</span>
            <span className="hint">
              {t(`${row.count} 条`, `${row.count} records`)}
              {dns ? average != null && t(` · 平均 ${duration(average)}`, ` · Avg ${duration(average)}`)
                : ` · ↓ ${bytes(row.download)} · ↑ ${bytes(row.upload)}`}
              {row.failures > 0 && t(` · 异常 ${row.failures}`, ` · ${row.failures} issues`)}
            </span>
            <span className="insight-track" aria-hidden><span style={{ width: `${percent}%` }} /></span>
          </span>
          <ChevronRight aria-hidden />
        </Button>;
      })}
    </div>
    <DialogFooter>
      <DialogClose asChild><Button type="button" variant="outline">{t("关闭", "Close")}</Button></DialogClose>
    </DialogFooter>
  </>;
}

function Details({ item, dns, disconnect, closing }: {
  item: RequestEntry; dns: boolean; disconnect: () => void; closing: boolean;
}) {
  const time = date.format(item.time) + " " + clock.format(item.time) + "." + String(item.time % 1000).padStart(3, "0");
  const note = ownerNote(item);
  const failedDial = item.failureKind || item.endReason === "failed" || (item.status === "failed" && !item.endReason);
  const elapsed = dns ? item.duration : item.attemptDuration ?? (failedDial ? undefined : item.duration);
  const elapsedLabel = dns ? (item.fakeIp ? t("原响应耗时", "Original latency") : t("解析耗时", "Lookup time"))
    : item.attemptDuration != null ? t("连接尝试耗时", "Connection attempt time") : t("持续时间", "Duration");
  const rule = matchedRule(item);
  return (
    <>
      <div className="request-details">
        <DialogHeader>
          <DialogTitle>{dns ? t("DNS 详情", "DNS details") : t("请求详情", "Request details")}</DialogTitle>
          <DialogDescription>{item.host || item.destination}</DialogDescription>
        </DialogHeader>
        <div className="request-app">
          <AppIcon item={item} />
          <div>
            <strong>{ownerName(item)}</strong>
            {note && <div className="text-xs text-muted">{note}</div>}
          </div>
        </div>
        <dl>
          <dt>{t("时间", "Time")}</dt><dd>{time}</dd>
          {dns ? (
            <>
              <dt>{t("查询类型", "Query type")}</dt><dd>{item.queryType}</dd>
              {item.initiator && <><dt>{t("查询用途", "Lookup purpose")}</dt><dd>
                {item.initiator === "rule" ? t("规则匹配", "Rule matching")
                  : item.initiator === "direct" ? t("直连解析", "Direct connection")
                    : t("应用查询", "App lookup")}
              </dd></>}
              <dt>{item.fakeIp ? t("原返回码", "Original RCODE") : t("返回码", "Response")}</dt><dd>{item.status}</dd>
              {item.fakeIp && <><dt>{t("返回给应用", "Returned to app")}</dt><dd>Fake-IP · {item.fakeIp}</dd></>}
              <dt>{item.fakeIp ? t("同期补查 IP", "Supplementary IPs") : t("解析结果", "Answers")}</dt>
              <dd aria-live="polite">{dnsAnswers(item, "\n")}</dd>
              {!!item.aliases?.length && <><dt>CNAME</dt><dd>{item.aliases.join("\n")}</dd></>}
            </>
          ) : (
            <>
              <dt>{t("状态", "Status")}</dt><dd>{statusText(state(item))}</dd>
              {item.failureKind && <><dt>{t("失败类型", "Failure type")}</dt><dd>{failureText(item.failureKind)}</dd></>}
              {item.failureMessage && <><dt>{t("错误原因", "Error details")}</dt><dd>{item.failureMessage}</dd></>}
              {item.endReason && <><dt>{t("结束原因", "End reason")}</dt><dd>{endText(item.endReason)}</dd></>}
              {item.endMessage && item.endMessage !== item.failureMessage && <>
                <dt>{t("结束详情", "End details")}</dt><dd>{item.endMessage}</dd>
              </>}
              {rule && <><dt>{t("匹配规则", "Matched rule")}</dt><dd>{rule}</dd></>}
              {item.ruleIndex != null && <><dt>{t("规则序号", "Rule number")}</dt><dd>{item.ruleIndex + 1}</dd></>}
              {item.chains?.length ? <><dt>{t("代理链", "Proxy chain")}</dt><dd>{item.chains.join(" → ")}</dd></> : null}
              {item.status !== "failed" && <>
                <dt>{t("上传", "Upload")}</dt><dd>{bytes(item.upload ?? 0)}</dd>
                <dt>{t("下载", "Download")}</dt><dd>{bytes(item.download ?? 0)}</dd>
              </>}
            </>
          )}
          {elapsed != null && (item.status !== "active" || elapsed > 0) &&
            <><dt>{elapsedLabel}</dt><dd>{duration(elapsed)}</dd></>}
          {item.app && item.uid != null && <><dt>UID</dt><dd>{item.uid}</dd></>}
          {item.network && <><dt>{t("协议", "Protocol")}</dt><dd>{item.network}</dd></>}
          {item.source && <><dt>{t("来源", "Source")}</dt><dd>{item.source}</dd></>}
          {item.destination && <><dt>{t("目标", "Destination")}</dt><dd>{item.destination}</dd></>}
          {item.remoteDestination && item.remoteDestination !== item.destination && <>
            <dt>{t("远端地址", "Remote endpoint")}</dt><dd>{item.remoteDestination}</dd>
          </>}
        </dl>
        {item.fakeIp && (
          <p className="mt-4 text-xs text-muted">
            {t("本次请求返回了虚拟地址。补查使用请求发生时的 DNS 配置，结果可能与代理实际连接的 IP 不同。",
              "The app received a synthetic address. The supplementary lookup used the DNS settings at query time. The proxy may connect to a different IP.")}
          </p>
        )}
      </div>
      <DialogFooter>
        {!dns && item.status === "active" &&
          <Button type="button" variant="outline" disabled={closing} onClick={disconnect}>
            <Unplug data-icon="inline-start" />{t("断开此连接", "Disconnect this flow")}
          </Button>}
        <DialogClose asChild>
          <Button type="button">{t("关闭", "Close")}</Button>
        </DialogClose>
      </DialogFooter>
    </>
  );
}

const sortOptions = {
  start: ["开始时间", "Start time"],
  total: ["总流量", "Total traffic"],
  download: ["下载量", "Downloaded"],
  upload: ["上传量", "Uploaded"],
  downloadRate: ["下载速度", "Download speed"],
  uploadRate: ["上传速度", "Upload speed"],
} satisfies Record<TrafficOrder, [string, string]>;

function metric(row: RequestEntry, order: TrafficOrder) {
  return trafficValue(row, row.sample, order, row.time);
}

const Row = memo(function Row({ item, dns, open, rowHeight, order }: {
  order: TrafficOrder;
  item: RequestEntry; dns: boolean; open: (item: RequestEntry) => void; rowHeight: number;
}) {
  const value = metric(item, order);
  const speed = order === "uploadRate" || order === "downloadRate";
  const result = state(item);
  const failed = dns ? result !== "NOERROR" : result === "failed" || result === "rejected";
  const ipv6Host = item.host.includes(":");
  const host = (ipv6Host ? item.destination || item.host : item.host) || item.destination;
  const port = !dns && !ipv6Host && item.host && item.destinationPort;
  const info = dns
    ? failed ? item.status : dnsAnswers(item, ", ")
    : item.failureMessage || item.endMessage || failureText(item.failureKind)
      || item.chains?.join(" → ") || matchedRule(item) || item.destination;
  const status = dns
    ? item.duration == null ? item.status : duration(item.duration)
    : statusText(result);
  return (
    <Item asChild className="request-row" style={{ height: rowHeight }} data-state={failed ? "failed" : item.status}>
      <button type="button" aria-haspopup="dialog" onClick={() => open(item)}>
        <AppIcon item={item} />
        <span className="request-host truncate">{host}
          {!!port && <span className="text-muted font-normal">:{port}</span>}
        </span>
        {dns || order === "start" ? <time>{clock.format(item.time)}</time> :
          <span className="request-metric">{Number.isFinite(value) ? bytes(Math.round(value)) + (speed ? "/s" : "") : "—"}</span>}
        <span className="request-origin">
          <span className="truncate">{ownerName(item)}</span>
          <span className="request-protocol">{dns ? item.queryType : item.network}</span>
        </span>
        <span className="request-state">{status}</span>
        <span className="request-info truncate">
          {dns && item.fakeIp && item.lookup === "resolved" && t("补查 · ", "Lookup · ")}{info}
        </span>
      </button>
    </Item>
  );
});

// Keep the toolbar still and limit updates to one viewport plus a few rows.
function LogList({ rows, dns, open, hold, order }: {
  order: TrafficOrder;
  rows: RequestEntry[];
  dns: boolean;
  open: (item: RequestEntry) => void;
  hold: (value: boolean) => void;
}) {
  const { prefs } = useAppearance();
  const rowHeight = Math.ceil(80 * Math.max(1, prefs.fontScale / 100));
  const ref = useRef<HTMLDivElement>(null);
  const [start, setStart] = useState(0);
  const [size, setSize] = useState(14);
  useLayoutEffect(() => {
    const list = ref.current!;
    const observer = new ResizeObserver(() => {
      setStart(Math.max(0, Math.floor(list.scrollTop / rowHeight) - 4));
      setSize(Math.ceil(list.clientHeight / rowHeight) + 9);
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [rowHeight]);
  const end = Math.min(rows.length, start + size);
  return (
    <div ref={ref} className="request-list" aria-label={t("请求记录", "Request log")} role="region"
      onScroll={event => {
        const top = event.currentTarget.scrollTop;
        hold(top > 1);
        setStart(Math.max(0, Math.floor(top / rowHeight) - 4));
      }}>
      <div style={{ paddingTop: start * rowHeight, paddingBottom: (rows.length - end) * rowHeight }}>
        {rows.slice(start, end).map(item => <Row key={item.id} item={item} dns={dns} order={order} open={open} rowHeight={rowHeight} />)}
      </div>
    </div>
  );
}

export function Requests({ back }: { back: () => void }) {
  const [kind, setKind] = useState<RequestKind>("normal");
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<TrafficOrder>("start");
  const [descending, setDescending] = useState(true);
  const [sorting, setSorting] = useState(false);
  const [filter, setFilter] = useState<QuickFilter>("all");
  const [insights, setInsights] = useState(false);
  const [focus, setFocus] = useState<DrillDown>();
  const [closeTarget, setCloseTarget] = useState<RequestEntry>();
  const [closing, setClosing] = useState(false);
  const [paused, setPaused] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const [position, setPosition] = useState(0);
  const [detail, setDetail] = useState<RequestEntry>();
  const [confirm, setConfirm] = useState(false);
  const [clearFailed, setClearFailed] = useState(false);
  const { snapshot, problem, clearing, clear, reload } = useRequestLog(kind, paused || browsing || confirm || insights);
  const dns = kind === "dns";
  const labels = { normal: t("普通请求", "Connections"), dns: t("DNS 请求", "DNS queries") };
  const ready = snapshot?.kind === kind;
  const items = ready ? snapshot.items : noRows;
  // Pin the last observed counters if the open row rolls out of the bounded log.
  useLayoutEffect(() => {
    if (!snapshot?.running) {
      setDetail(undefined);
      setConfirm(false);
      setCloseTarget(undefined);
      setInsights(false);
      setFocus(undefined);
    } else if (detail) {
      const current = items.find(item => item.id === detail.id);
      if (current && current !== detail) setDetail(current);
      else if (!current && (detail.lookup === "pending" || detail.ownerPending)) {
        setDetail({ ...detail, ownerPending: false, lookup: detail.lookup === "pending" ? undefined : detail.lookup });
      }
    }
  }, [snapshot?.running, items, detail]);
  const search = query.trim().toLowerCase();
  const rows = useMemo(() => {
    const filtered = items.filter(row => quickMatch(row, filter) &&
      (!focus || groupKey(row, focus.group) === focus.key) && (!search || matches(row, search)));
    if (dns || (order === "start" && descending)) return filtered;
    return [...filtered].sort((a, b) => compareTraffic(metric(a, order), metric(b, order), descending));
  }, [items, search, dns, order, descending, filter, focus]);
  const filtering = !!search || !!focus || filter !== "all";
  const dismiss = useCallback(() => {
    setConfirm(false);
    setDetail(undefined);
    setInsights(false);
  }, []);

  function changeKind(next: string) {
    if ((next !== "normal" && next !== "dns") || next === kind || clearing) return;
    dismiss();
    setKind(next);
    setClearFailed(false);
    setQuery("");
    setFocus(undefined);
    setFilter("all");
    follow();
  }

  function top() {
    // While already following the latest entries, keep matching rows mounted
    // as the search changes so their application icons can be reused.
    if (browsing) setPosition(n => n + 1);
    setBrowsing(false);
  }
  function follow() {
    setPaused(false);
    top();
  }
  async function clearSelected() {
    setConfirm(false);
    if (await clear()) {
      setFocus(undefined);
      top();
      setClearFailed(false);
    } else {
      setClearFailed(true);
    }
  }

  async function disconnect(target: RequestEntry) {
    setClosing(true);
    try {
      const { closed } = await request<{ closed: boolean }>({ action: "closeRequest", id: target.id, time: target.time });
      if (!closed) notifyRequestFailure(t("这条连接已结束或记录已失效。", "This connection has ended or its record expired."));
      dismiss();
      follow();
      reload();
    } catch {
      notifyRequestFailure(t("无法断开这条连接。", "Could not disconnect this flow."));
    } finally {
      setClosing(false);
    }
  }

  const message = !android ? t("请在安卓应用中查看请求", "Open the Android app to view requests")
    : !ready ? problem ? t("暂时无法读取请求", "Requests unavailable") : t("正在读取请求…", "Loading requests…")
    : !snapshot.running ? t("代理未启动", "Proxy is off")
    : filtering ? t("没有匹配的请求", "No matching requests")
    : paused ? t("刷新已暂停", "Updates paused") : dns ? t("等待 DNS 查询", "Waiting for DNS queries") : t("等待新连接", "Waiting for connections");
  const EmptyIcon = search ? Search : !snapshot?.running ? Unplug : dns ? Globe2 : Activity;
  const action = paused ? t("继续刷新", "Resume updates") : t("暂停刷新", "Pause updates");

  return (
    <section className="page requests settings-ui" data-stagger="">
      <DetailHeader title={t("请求", "Requests")} back={sorting ? () => setSorting(false) : closeTarget
        ? () => setCloseTarget(undefined) : detail || confirm || insights ? dismiss : back}>
        <HeaderButtonGroup aria-label={t("记录操作", "Log actions")}>
          <GlassButtonGroupItem aria-label={dns ? t("DNS 分析", "DNS insights") : t("连接分析", "Connection insights")}
            aria-haspopup="dialog" disabled={!rows.length || clearing} onClick={() => setInsights(true)}>
            <ChartNoAxesColumn />
          </GlassButtonGroupItem>
          <GlassButtonGroupSeparator />
          <GlassButtonGroupItem aria-label={action} disabled={!snapshot?.running || clearing}
            onClick={() => paused ? follow() : setPaused(true)}>
            {paused ? <Play /> : <Pause />}
          </GlassButtonGroupItem>
          <GlassButtonGroupSeparator />
          <GlassButtonGroupItem aria-label={t("清空记录", "Clear log")}
            aria-haspopup="dialog" disabled={!items.length || clearing} onClick={() => setConfirm(true)}>
            <Trash2 />
          </GlassButtonGroupItem>
        </HeaderButtonGroup>
      </DetailHeader>
      <Tabs value={kind} onValueChange={changeKind} className="request-tabs" data-stagger="">
        <TabsList aria-label={t("请求类型", "Request type")} className="w-full">
          <TabsTrigger value="normal" disabled={clearing}><Activity aria-hidden />{labels.normal}</TabsTrigger>
          <TabsTrigger value="dns" disabled={clearing}><Globe2 aria-hidden />{labels.dns}</TabsTrigger>
        </TabsList>
        <TabsContent value={kind} className="request-panel" data-stagger="">
          <ClearableInput aria-label={t("搜索请求", "Search requests")} autoComplete="off" autoCapitalize="none"
            spellCheck={false} enterKeyHint="search" value={query} icon={<Search aria-hidden />}
            clearLabel={t("清空搜索", "Clear search")}
            placeholder={dns ? t("搜索应用、域名或 IP", "Apps, DNS or IP") : t("搜索应用、域名或错误", "Apps, hosts or errors")}
            onValueChange={text => { setQuery(text); top(); }}
            onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} />
          <Choices<QuickFilter> label={t("筛选请求", "Filter requests")} value={filter}
            choices={dns ? [["all", t("全部", "All")], ["issues", t("异常", "Issues")], ["slow", "≥250 ms"], ["ipv6", "AAAA"]]
              : [["all", t("全部", "All")], ["active", t("活跃", "Active")], ["issues", t("异常", "Issues")], ["closed", t("结束", "Closed")]]}
            onChange={next => { setFilter(next); top(); }} />
          {focus && <Button type="button" variant="outline" className="request-focus"
            aria-label={t(`取消筛选 ${focus.label}`, `Clear filter ${focus.label}`)}
            onClick={() => { setFocus(undefined); top(); }}>
            <span className="truncate">{focus.label}</span><X aria-hidden />
          </Button>}
          <div className="request-feed">
            <div className="request-summary-line">
              <div className="request-summary">
                {clearFailed ? <span role="alert">{t("清空失败，请重试", "Could not clear the log. Try again.")}</span>
                  : problem ? <Button size="sm" variant="link" onClick={() => { follow(); reload(); }}>
                    {problem}{t("，重试", ". Retry")}
                  </Button>
                  : <span>{!ready && android ? t("正在读取", "Loading") : !snapshot?.running ? t("未连接", "Disconnected") : paused ? t("已暂停刷新", "Paused") : browsing ? t("查看历史", "History") : t("实时更新", "Live")}</span>}
                {browsing ? <Button type="button" size="sm" variant="ghost" onClick={follow}>
                  <ArrowUpToLine data-icon="inline-start" />{t("回到最新", "Latest")}
                </Button>
                  : <span>{filtering ? rows.length + " / " : ""}{items.length}{t(" 条", items.length === 1 ? " entry" : " entries")}</span>}
              </div>
              {!dns && <div className="flex items-center gap-1">
                {snapshot?.running&&<FlowWatch t={t} paused={paused||browsing||clearing} read={()=>rows.filter(row=>state(row)==="active").map(row=>({
                  id:JSON.stringify([row.id,row.time]),host:row.host||row.destination||t("未知目标","Unknown"),protocol:row.network??"—",
                  upload:row.upload??0,download:row.download??0
                }))}/>}
                <Select open={sorting} onOpenChange={setSorting} value={order} onValueChange={value => {
                  if (Object.prototype.hasOwnProperty.call(sortOptions, value)) { setOrder(value as TrafficOrder); top(); }
                }}>
                  <SelectTrigger size="sm" aria-label={t("连接排序", "Sort connections")}><SelectValue /></SelectTrigger>
                  <SelectContent className="settings-popup" position="popper" align="end" collisionPadding={12}>
                    <SelectGroup>
                      {Object.entries(sortOptions).map(([key, label]) =>
                        <SelectItem key={key} value={key}>{t(...label)}</SelectItem>)}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                <Button type="button" size="icon" variant="ghost" onClick={() => { setDescending(!descending); top(); }}
                  aria-label={descending ? t("切换到升序", "Sort ascending") : t("切换到降序", "Sort descending")}>
                  {descending ? <ArrowDownWideNarrow /> : <ArrowUpNarrowWide />}
                </Button>
              </div>}
              {dns && <DnsCacheButton compact disabled={!ready || !snapshot?.running || clearing} />}
            </div>
            {rows.length ? (
              <LogList key={position} order={order} rows={rows} dns={dns} open={setDetail} hold={setBrowsing} />
            ) : (
              <Empty className="request-empty">
                <EmptyHeader>
                  <EmptyMedia><EmptyIcon aria-hidden strokeWidth={1.4} /></EmptyMedia>
                  <EmptyTitle>{message}</EmptyTitle>
                  {ready && !snapshot.running && <EmptyDescription>
                    {t("在主页启动代理后，经过内核的请求会显示在这里。", "Start the proxy on Home to see requests handled by the core.")}
                  </EmptyDescription>}
                </EmptyHeader>
              </Empty>
            )}
          </div>
        </TabsContent>
      </Tabs>
      <Dialog open={insights} onOpenChange={setInsights}>
        {insights && <DialogContent showCloseButton={false} className="settings-popup request-insights">
          <RequestBreakdown rows={rows} dns={dns} drill={next => { setFocus(next); setInsights(false); top(); }} />
        </DialogContent>}
      </Dialog>
      <Dialog open={!!detail} onOpenChange={show => { if (!show) setDetail(undefined); }}>
        {detail && <DialogContent showCloseButton={false} className="settings-popup request-dialog">
          <Details item={detail} dns={dns} closing={closing} disconnect={() => setCloseTarget(detail)} />
        </DialogContent>}
      </Dialog>
      <AlertDialog open={!!closeTarget} onOpenChange={open => { if (!open) setCloseTarget(undefined); }}>
        <AlertDialogContent className="settings-popup">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("断开此连接？", "Disconnect this flow?")}</AlertDialogTitle>
            <AlertDialogDescription className="wrap-anywhere">
              {closeTarget?.destination || closeTarget?.host}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("取消", "Cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={closing}
              onClick={() => { if (closeTarget) void disconnect(closeTarget); }}>{t("断开", "Disconnect")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent className="settings-popup">
          <AlertDialogHeader>
            <AlertDialogTitle>{t(`清空${labels[kind]}记录？`, dns ? "Clear DNS history?" : "Clear connection history?")}</AlertDialogTitle>
            <AlertDialogDescription>{t("将删除这一类的全部记录，现有连接不受影响。", "This clears the selected log. Active connections will stay open.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("取消", "Cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void clearSelected()}>{t("清空", "Clear")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
