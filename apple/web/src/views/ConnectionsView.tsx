import { useI18n, type Language } from "@/i18n";
import { useVisualEffects } from "@/effects/library/preferences";
import { ArrowDown, ArrowDownWideNarrow, ArrowUp, ArrowUpNarrowWide, Cable, ChevronRight, LoaderCircle, Pause, Play, SearchX, X } from "lucide-react";
import { useMemo, useState } from "react";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { GlassLayer } from "@/components/liquid-glass/glass-layer";
import { GlassCard } from "@/components/liquid-glass/glass-card";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter,
  GlassDialogTitle, GlassDialogTrigger } from "@/components/liquid-glass/glass-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { messageOf, runtime, type Connection, type RuntimeStatus } from "@/runtime";
import { formatBytes, formatTimestamp, matchesSearch, MoreRows, ViewEmpty, ViewError, ViewSearch } from "./common";
import { ViewEffect } from "./ViewEffect";
import { MotionBytes } from "./BusinessEffects";
import { MicroEffect } from "@/effects/library/text-micro";
import { WarmTooltipGroup } from "@/effects/library/text-micro/upstream/WarmTooltip";
import { useConnections } from "./ConnectionsProvider";
import { sortConnections, type ConnectionOrder } from "./connectionTraffic";
import { breakdown, canonicalHost } from "../../../../src/connectionInsights";

const pageSize = 60;
const orders: Record<ConnectionOrder, [string, string]> = {
  start: ["开始时间", "Start time"],
  total: ["总流量", "Total traffic"],
  download: ["下载量", "Downloaded"],
  upload: ["上传量", "Uploaded"],
  downloadRate: ["下载速率", "Download speed"],
  uploadRate: ["上传速率", "Upload speed"],
};

import { FlowWatch } from "../../../../src/experience/FlowWatch"

function speed(rate: number | undefined, language: Language) {
  return rate == null ? "—" : `${formatBytes(rate, language)}/s`;
}

function socket(target: string, port?: string | number) {
  if (!port) return target;
  const address = target.includes(":") && !target.startsWith("[") ? `[${target}]` : target;
  return `${address}:${port}`;
}

function destination(connection: Connection, unknown: string) {
  const { host, destinationIP, destinationPort } = connection.metadata;
  return socket(host || destinationIP || unknown, destinationPort);
}

type Group = "host" | "rule" | "outbound" | "network";
type Focus = { group: Group; value: string };

function connectionKey(item: Connection, group: Group) {
  switch (group) {
    case "host": return canonicalHost(item.metadata.host || item.metadata.destinationIP);
    case "rule": return [item.rule, item.rulePayload].filter(Boolean).join(" · ");
    // Mihomo reports the outbound first, followed by its enclosing policies.
    case "outbound": return item.chains?.[0] ?? "";
    case "network": return item.metadata.network?.toUpperCase() ?? "";
  }
}

function ConnectionDetails({ item, active, dismiss }: { item: Connection; active: boolean; dismiss: () => void }) {
  const { t, language } = useI18n();
  const metadata = item.metadata;
  const rule = connectionKey(item, "rule");
  return <GlassDialog open onOpenChange={open => { if (!open) dismiss(); }}>
    <GlassDialogContent>
      <GlassDialogTitle>{t("连接详情", "Connection details")}</GlassDialogTitle>
      <GlassDialogDescription className="wrap-anywhere">{destination(item, t("未知目标", "Unknown destination"))}</GlassDialogDescription>
      <dl className="apple-flow-details">
        <dt>{t("状态", "Status")}</dt><dd>{active ? t("活跃", "Active") : t("已结束", "Ended")}</dd>
        <dt>{t("建立时间", "Started")}</dt><dd>{formatTimestamp(item.start, true, language) || "—"}</dd>
        {metadata.process && <><dt>{t("进程", "Process")}</dt><dd>{metadata.process}</dd></>}
        {metadata.sourceIP && <><dt>{t("来源", "Source")}</dt><dd>{socket(metadata.sourceIP, metadata.sourcePort)}</dd></>}
        {metadata.destinationIP && metadata.host && <><dt>{t("目标 IP", "Target IP")}</dt><dd>{metadata.destinationIP}</dd></>}
        {metadata.remoteDestination && <><dt>{t("远端地址", "Remote endpoint")}</dt><dd>{metadata.remoteDestination}</dd></>}
        {metadata.network && <><dt>{t("协议", "Protocol")}</dt><dd>{metadata.network.toUpperCase()}</dd></>}
        {metadata.type && <><dt>{t("入口", "Inbound")}</dt><dd>{metadata.type}</dd></>}
        {metadata.dnsMode && <><dt>DNS</dt><dd>{metadata.dnsMode}</dd></>}
        {rule && <><dt>{t("匹配规则", "Rule")}</dt><dd>{rule}</dd></>}
        {!!item.chains?.length && <><dt>{t("代理链", "Route")}</dt><dd>{[...item.chains].reverse().join(" → ")}</dd></>}
        <dt>{t("下载", "Download")}</dt><dd>{formatBytes(item.download, language)}</dd>
        <dt>{t("上传", "Upload")}</dt><dd>{formatBytes(item.upload, language)}</dd>
      </dl>
      <GlassDialogFooter><GlassDialogClose>{t("关闭", "Close")}</GlassDialogClose></GlassDialogFooter>
    </GlassDialogContent>
  </GlassDialog>;
}

export function ConnectionsView({ status }: { status: RuntimeStatus }) {
  const { t, language } = useI18n();
  const { liveGlass } = useVisualEffects();
  const unknown = t("未知目标", "Unknown destination");
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const [order, setOrder] = useState<ConnectionOrder>("start");
  const [descending, setDescending] = useState(true);
  const [closing, setClosing] = useState<string | null>();
  const [closeError, setCloseError] = useState("");
  const { data: latest, error, loading, reload } = useConnections();
  const [paused, setPaused] = useState<typeof latest>();
  const [view, setView] = useState<Group | "list">("list");
  const [rankBy, setRankBy] = useState<"count" | "traffic">("traffic");
  const [focus, setFocus] = useState<Focus>();
  const [detail, setDetail] = useState<Connection>();
  const data = paused ?? latest;
  const activeDetail = detail && latest?.connections?.find(item => item.id === detail.id && item.start === detail.start);
  const groupLabels = {
    list: t("明细", "Details"), host: t("目标", "Host"), rule: t("规则", "Rule"),
    outbound: t("出口", "Exit"), network: t("协议", "Protocol"),
  };
  const count = data?.connections?.length ?? 0;
  const query = filter.trim().toLocaleLowerCase();
  const matching = useMemo(() => {
    if (!data?.connections) return [];
    return data.connections.filter(item => (!focus || connectionKey(item, focus.group) === focus.value) &&
      (!query || matchesSearch(query, destination(item, unknown), item.metadata.sourceIP, item.metadata.process,
        item.metadata.destinationIP, item.metadata.network, item.rule, item.rulePayload, item.chains?.join(" "))));
  }, [data, query, unknown, focus]);
  const filtered = useMemo(() => data && view === "list" ? sortConnections(matching, data.rates, order, descending) : [],
    [data, matching, order, descending, view]);
  const summary = useMemo(() => view === "list" ? undefined :
    breakdown(matching, item => connectionKey(item, view), item => item, rankBy), [matching, view, rankBy]);
  const countLabel = query || focus ? `${matching.length} / ${count}` : count;
  const direction = descending ? t("降序，切换为升序", "Descending. Switch to ascending") : t("升序，切换为降序", "Ascending. Switch to descending");

  async function close(id?: string) {
    setClosing(id ?? null);
    setCloseError("");
    try {
      await runtime.closeConnection(id);
      setPaused(undefined);
      reload();
    } catch (error) {
      setCloseError(messageOf(error));
    } finally {
      setClosing(undefined);
    }
  }

  return (
    <section className="apple-view" aria-label={t("活动连接", "Active connections")}>
      <div className="apple-view-toolbar apple-connection-toolbar">
        <ViewSearch query={filter} setQuery={(value) => { setFilter(value); setLimit(pageSize); }} label={t("搜索目标、来源或规则", "Search destinations, sources, or rules")} />
        {view === "list" && <div className="apple-connection-order">
          <Select value={order} onValueChange={(value) => { setOrder(value as ConnectionOrder); setLimit(pageSize); }}>
            <SelectTrigger aria-label={t("连接排序", "Sort connections by")} className="apple-glass-button" data-glass-host="">
              <GlassLayer material="clear" tint={0.22} blur={12} live={liveGlass} swell={false} pull={false} />
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              <SelectGroup>
                {Object.entries(orders).map(([key, labels]) => <SelectItem value={key} key={key}>{t(...labels)}</SelectItem>)}
              </SelectGroup>
            </SelectContent>
          </Select>
          <GlassButton type="button" material="tinted" className="apple-glass-button apple-glass-icon" title={direction} aria-label={direction}
            icon={descending ? <ArrowDownWideNarrow /> : <ArrowUpNarrowWide />}
            onClick={() => { setDescending((value) => !value); setLimit(pageSize); }} />
        </div>}
        <div className="apple-view-actions">
          {status.running&&data&&<FlowWatch key={status.startedAt} paused={!!paused} t={t} read={()=>matching.map(row=>({
            id:JSON.stringify([row.id,row.start]),host:destination(row,unknown),protocol:row.metadata.network??"—",
            upload:row.upload??0,download:row.download??0
          }))}/>}
          <span className="apple-view-count">{t(`${countLabel} 条连接`, `${countLabel} ${count === 1 ? "connection" : "connections"}`)}</span>
          <GlassButton className="apple-glass-button apple-glass-icon" material="tinted"
            aria-label={paused ? t("继续刷新连接", "Resume connections") : t("暂停刷新连接", "Pause connections")}
            disabled={!data || closing !== undefined} icon={paused ? <Play /> : <Pause />}
            onClick={() => setPaused(paused ? undefined : data)} />
          {!!count && !query && !focus && !paused && <GlassDialog alert>
            <GlassDialogTrigger material="tinted" className="apple-glass-button" icon={<X />}
              disabled={closing !== undefined}>{t("关闭全部", "Close all")}</GlassDialogTrigger>
            <GlassDialogContent>
              <GlassDialogTitle>{t("关闭所有连接？", "Close all connections?")}</GlassDialogTitle>
              <GlassDialogDescription>{t("当前经过代理的连接会立即断开。", "Active proxied connections will disconnect immediately.")}</GlassDialogDescription>
              <GlassDialogFooter>
                <GlassDialogClose>{t("取消", "Cancel")}</GlassDialogClose>
                <GlassDialogClose variant="solid" onClick={() => void close()}>{t("关闭所有连接", "Close all connections")}</GlassDialogClose>
              </GlassDialogFooter>
            </GlassDialogContent>
          </GlassDialog>}
        </div>
      </div>
      <div className="apple-breakdown-options">
        <Select value={view} onValueChange={value => { setView(value as Group | "list"); setFocus(undefined); setLimit(pageSize); }}>
          <SelectTrigger aria-label={t("连接视图", "Connection view")}><SelectValue /></SelectTrigger>
          <SelectContent position="popper">
            <SelectGroup>{Object.entries(groupLabels).map(([key, name]) =>
              <SelectItem key={key} value={key}>{key === "list" ? name : t(`按${name}汇总`, `Group by ${name.toLowerCase()}`)}</SelectItem>)}</SelectGroup>
          </SelectContent>
        </Select>
        {summary && <Select value={rankBy} onValueChange={value => setRankBy(value as "count" | "traffic")}>
          <SelectTrigger aria-label={t("汇总排序", "Rank groups by")}><SelectValue /></SelectTrigger>
          <SelectContent position="popper"><SelectGroup>
            <SelectItem value="traffic">{t("总流量", "Total traffic")}</SelectItem>
            <SelectItem value="count">{t("连接数", "Connection count")}</SelectItem>
          </SelectGroup></SelectContent>
        </Select>}
        {focus && <Button variant="secondary" className="apple-row-action max-w-full" onClick={() => {
          setView(focus.group); setFocus(undefined); setLimit(pageSize);
        }}>
          <span className="truncate">{groupLabels[focus.group]} · {focus.value || t("未知", "Unknown")}</span><X aria-hidden />
        </Button>}
        {paused && <span role="status" className="apple-view-note">{t("已暂停，显示快照", "Paused · snapshot")}</span>}
      </div>
      <ViewError message={closeError || error} />
      {data && <div className="apple-connection-summary" aria-label={t("连接流量累计", "Total connection traffic")}>
        <GlassCard className="apple-stat-glass rounded-2xl" tint={0.14} blur={6} live={liveGlass}>
          <dl><dt><ArrowDown aria-hidden />{t("下载", "Download")}</dt><dd><MotionBytes bytes={data.downloadTotal} language={language} /></dd>
            <dd className="apple-connection-speed">{speed(data.traffic.downloadRate, language)}</dd></dl>
        </GlassCard>
        <GlassCard className="apple-stat-glass rounded-2xl" tint={0.14} blur={6} live={liveGlass}>
          <dl><dt><ArrowUp aria-hidden />{t("上传", "Upload")}</dt><dd><MotionBytes bytes={data.uploadTotal} language={language} /></dd>
            <dd className="apple-connection-speed">{speed(data.traffic.uploadRate, language)}</dd></dl>
        </GlassCard>
      </div>}
      <ViewEffect effect="gradual-blur">
        {!matching.length ? (
          <ViewEmpty icon={(query || focus) && count ? SearchX : Cable}
            title={loading ? t("正在读取连接", "Loading connections") : (query || focus) && count ? t("没有匹配的连接", "No matching connections") : t("没有活动连接", "No active connections")}>
            {!status.running ? t("启动代理后，经过核心的连接会显示在这里。", "Connections routed through the proxy appear here once it is running.") :
              loading ? t("等待代理核心返回连接状态。", "Waiting for the proxy core to report connections.") : (query || focus) && count ? t("试试其他地址或分流规则。", "Try a different address or rule.") : t("当前没有流量经过代理核心。", "No traffic is passing through the proxy core.")}
          </ViewEmpty>
        ) : summary && view !== "list" ? (
          <Card className="apple-pane apple-reading-pane">
            <CardHeader><CardTitle>{t(`${summary.ranked.length} 组 · 当前连接`, `${summary.ranked.length} groups · Current flows`)}
              {" · "}{formatBytes(summary.total.download + summary.total.upload, language)}</CardTitle></CardHeader>
            <CardContent className="apple-view-card-list">
              <ul className="apple-view-list">
                {summary.ranked.slice(0, limit).map(row => {
                  const volume = row.upload + row.download;
                  const total = summary.total.download + summary.total.upload;
                  const ratio = rankBy === "traffic" && total ? volume / total : row.count / summary.total.count;
                  return <li key={row.key}>
                    <Button variant="ghost" className="apple-breakdown-row" onClick={() => {
                      setFocus({ group: view, value: row.key }); setView("list"); setLimit(pageSize);
                    }}>
                      <span className="apple-row-copy">
                        <span className="apple-row-name">{row.key || t("未知", "Unknown")}</span>
                        <span className="apple-row-caption">{t(`${row.count} 条`, `${row.count} flows`)}
                          {" · ↓ "}{formatBytes(row.download, language)}{" · ↑ "}{formatBytes(row.upload, language)}</span>
                        <span className="apple-breakdown-track" aria-hidden><span style={{ width: `${ratio * 100}%` }} /></span>
                      </span>
                      <span>{formatBytes(volume, language)}</span><ChevronRight aria-hidden />
                    </Button>
                  </li>;
                })}
              </ul>
              <MoreRows remaining={summary.ranked.length - limit} showMore={() => setLimit(value => value + pageSize)} />
            </CardContent>
          </Card>
        ) : (
          <Card className="apple-pane apple-reading-pane">
            <CardHeader><CardTitle>{t("连接明细", "Connection details")}</CardTitle></CardHeader>
            <CardContent className="apple-view-card-list">
              <WarmTooltipGroup>
                <ul className="apple-view-list">
                  {filtered.slice(0, limit).map(({ item, sample, total }) => {
                    const target = destination(item, unknown);
                    const route = item.chains?.join(" → ");
                    const rule = [item.rule, item.rulePayload].filter(Boolean).join(" · ");
                    const network = item.metadata.network?.toUpperCase();
                    const startedAt = formatTimestamp(item.start, false, language);
                    return (
                      <li className="apple-view-row apple-connection-row" key={item.id}>
                        <button type="button" className="apple-row-copy apple-flow-target" onClick={() => setDetail(item)}
                          aria-haspopup="dialog" aria-label={t(`查看连接 ${target}`, `Inspect ${target}`)}>
                          <span className="apple-row-name apple-connection-target">{target}</span>
                          {route && <span className="apple-row-caption" title={route}>{route}</span>}
                          {rule && <span className="apple-row-caption" title={rule}>{rule}</span>}
                          {order === "total" && <span className="apple-connection-total">{t("总流量", "Total traffic")} {formatBytes(total, language)}</span>}
                          <span className="apple-row-caption apple-connection-mobile-meta">{[network, startedAt].filter(Boolean).join(" · ")}</span>
                        </button>
                        <div className="apple-connection-route">
                          {network && <Badge variant="outline">{network}</Badge>}
                          <span className="apple-row-caption">{startedAt}</span>
                        </div>
                        <div className="apple-connection-bytes">
                          <span><ArrowDown aria-label={t("下载", "Download")} />{formatBytes(item.download, language)}</span>
                          <span className="apple-connection-speed" title={t(...orders.downloadRate)}>{speed(sample?.downloadRate, language)}</span>
                          <span><ArrowUp aria-label={t("上传", "Upload")} />{formatBytes(item.upload, language)}</span>
                          <span className="apple-connection-speed" title={t(...orders.uploadRate)}>{speed(sample?.uploadRate, language)}</span>
                        </div>
                        <MicroEffect effect="warm-tooltip" label={t("关闭此连接", "Close this connection")} tooltipSide="left"
                          className="apple-connection-route-tooltip">
                          <Button variant="ghost" size="icon" className="apple-row-action" disabled={!!paused || closing !== undefined || !item.id} aria-label={t(`关闭到 ${target} 的连接`, `Close connection to ${target}`)}
                            onClick={() => void close(item.id)}>
                            {closing === item.id ? <LoaderCircle className="motion-safe:animate-spin" /> : <X />}
                          </Button>
                        </MicroEffect>
                      </li>
                    );
                  })}
                </ul>
              </WarmTooltipGroup>
              <MoreRows remaining={filtered.length - limit} showMore={() => setLimit((value) => value + pageSize)} />
            </CardContent>
          </Card>
        )}
      </ViewEffect>
      {detail && <ConnectionDetails item={paused ? detail : activeDetail ?? detail} active={!!activeDetail} dismiss={() => setDetail(undefined)} />}
    </section>
  );
}
