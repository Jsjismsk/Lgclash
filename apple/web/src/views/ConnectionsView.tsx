import { useI18n, type Language } from "@/i18n";
import { useVisualEffects } from "@/effects/library/preferences";
import { ArrowDown, ArrowDownWideNarrow, ArrowUp, ArrowUpNarrowWide, Cable, LoaderCircle, SearchX, X } from "lucide-react";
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

const pageSize = 60;
const orders: Record<ConnectionOrder, [string, string]> = {
  start: ["开始时间", "Start time"],
  total: ["总流量", "Total traffic"],
  download: ["下载量", "Downloaded"],
  upload: ["上传量", "Uploaded"],
  downloadRate: ["下载速率", "Download speed"],
  uploadRate: ["上传速率", "Upload speed"],
};

function speed(rate: number | undefined, language: Language) {
  return rate == null ? "—" : `${formatBytes(rate, language)}/s`;
}

function destination(connection: Connection, unknown: string) {
  const { host, destinationIP, destinationPort } = connection.metadata;
  const target = host || destinationIP || unknown;
  const address = target.includes(":") && !target.startsWith("[") ? `[${target}]` : target;
  return destinationPort ? `${address}:${destinationPort}` : address;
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
  const { data, error, loading, reload } = useConnections();
  const count = data?.connections?.length ?? 0;
  const query = filter.trim().toLocaleLowerCase();
  const filtered = useMemo(() => {
    if (!data?.connections) return [];
    const matches = query ? data.connections.filter((item) => matchesSearch(query, destination(item, unknown), item.metadata.sourceIP,
      item.metadata.destinationIP, item.metadata.network, item.rule, item.rulePayload, item.chains?.join(" "))) : data.connections;
    return sortConnections(matches, data.rates, order, descending);
  }, [data, query, unknown, order, descending]);
  const countLabel = query ? `${filtered.length} / ${count}` : count;
  const direction = descending ? t("降序，切换为升序", "Descending. Switch to ascending") : t("升序，切换为降序", "Ascending. Switch to descending");

  async function close(id?: string) {
    setClosing(id ?? null);
    setCloseError("");
    try {
      await runtime.closeConnection(id);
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
        <div className="apple-connection-order">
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
        </div>
        <div className="apple-view-actions">
          <span className="apple-view-count">{t(`${countLabel} 条连接`, `${countLabel} ${count === 1 ? "connection" : "connections"}`)}</span>
          {!!count && <GlassDialog alert>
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
        {!filtered.length ? (
          <ViewEmpty icon={query && count ? SearchX : Cable}
            title={loading ? t("正在读取连接", "Loading connections") : query && count ? t("没有匹配的连接", "No matching connections") : t("没有活动连接", "No active connections")}>
            {!status.running ? t("启动代理后，经过核心的连接会显示在这里。", "Connections routed through the proxy appear here once it is running.") :
              loading ? t("等待代理核心返回连接状态。", "Waiting for the proxy core to report connections.") : query && count ? t("试试其他地址或分流规则。", "Try a different address or rule.") : t("当前没有流量经过代理核心。", "No traffic is passing through the proxy core.")}
          </ViewEmpty>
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
                        <div className="apple-row-copy">
                          <span className="apple-row-name apple-connection-target">{target}</span>
                          {route && <span className="apple-row-caption" title={route}>{route}</span>}
                          {rule && <span className="apple-row-caption" title={rule}>{rule}</span>}
                          {order === "total" && <span className="apple-connection-total">{t("总流量", "Total traffic")} {formatBytes(total, language)}</span>}
                          <span className="apple-row-caption apple-connection-mobile-meta">{[network, startedAt].filter(Boolean).join(" · ")}</span>
                        </div>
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
                          <Button variant="ghost" size="icon" className="apple-row-action" disabled={closing !== undefined || !item.id} aria-label={t(`关闭到 ${target} 的连接`, `Close connection to ${target}`)}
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
    </section>
  );
}
