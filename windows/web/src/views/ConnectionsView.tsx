import { useI18n, type Language } from "@/i18n";
import { ArrowDown, ArrowDownWideNarrow, ArrowUp, ArrowUpNarrowWide, Cable, ChevronLeft, ChevronRight,
  CircleMinus, Columns3, LoaderCircle, Pause, Play, RotateCcw, SearchX, X } from "lucide-react";
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useVisualEffects } from "@/effects/library/preferences";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { GlassLayer } from "@/components/liquid-glass/glass-layer";
import { GlassCard } from "@/components/liquid-glass/glass-card";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter,
  GlassDialogTitle, GlassDialogTrigger } from "@/components/liquid-glass/glass-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { messageOf, runtime, type RuntimeStatus } from "@/runtime";
import { formatBytes, formatTimestamp, matchesSearch, ViewEmpty, ViewError, ViewSearch } from "./common";
import { ViewEffect } from "./ViewEffect";
import { MotionBytes } from "./BusinessEffects";
import { MicroEffect } from "@/effects/library/text-micro";
import { WarmTooltipGroup } from "@/effects/library/text-micro/upstream/WarmTooltip";
import { useConnections } from "./ConnectionsProvider";
import { changeColumn, connectionPage, destination, loadColumns, optionalColumns, removeFromFrozen, saveColumns,
  sortConnections, type ConnectionColumn, type ConnectionOrder, type FrozenTable } from "./connectionTraffic";
import "./connections.css";

const columnNames: Record<ConnectionOrder, string> = {
  start: "Started", total: "Total", download: "Down", upload: "Up", downloadRate: "Down/s", uploadRate: "Up/s",
};
const orders: Record<ConnectionOrder, [string, string]> = {
  start: ["开始时间", "Start time"],
  total: ["总流量", "Total traffic"],
  download: ["下载量", "Downloaded"],
  upload: ["上传量", "Uploaded"],
  downloadRate: ["下载速率", "Download speed"],
  uploadRate: ["上传速率", "Upload speed"],
};

const labels: Record<ConnectionColumn, [string, string]> = {
  network: ["协议", "Protocol"], chain: ["代理链", "Chain"], rule: ["匹配规则", "Rule"], ...orders,
};
const columnWidths: Record<ConnectionColumn, number> = {
  network: 60, chain: 90, rule: 90, download: 73, upload: 73,
  downloadRate: 84, uploadRate: 84, total: 73, start: 94,
};

const ColumnPicker = memo(function ColumnPicker({ columns, onChange }: {
  columns: readonly ConnectionColumn[]; onChange: (next: readonly ConnectionColumn[]) => void;
}) {
  const { colors } = useVisualEffects();
  const { t } = useI18n();
  const [storageFailed, setStorageFailed] = useState(false);
  function apply(next: readonly ConnectionColumn[]) {
    setStorageFailed(!saveColumns(next));
    onChange(next);
  }
  return (
    <GlassDialog>
      <GlassDialogTrigger size="sm" material="tinted" className="apple-glass-button connection-columns-trigger"
        icon={<Columns3 />} iconPosition="start">{t("显示列", "Columns")}</GlassDialogTrigger>
      <GlassDialogContent className="connections-dialog" tint={0.88}>
        <GlassDialogTitle>{t("选择显示列", "Choose columns")}</GlassDialogTitle>
        <GlassDialogDescription>
          {t("目标地址与断开按钮始终显示。请至少保留一项。", "Destination and Close stay visible. Choose at least one other column.")}
        </GlassDialogDescription>
        <div className="connection-column-options">
          {optionalColumns.map((key) => {
            const checked = columns.includes(key);
            return <Switch key={key} size="sm" checked={checked} color={colors[0]} labelSide="left"
              disabled={checked && columns.length === 1} label={t(...labels[key])}
              onChange={(show) => apply(changeColumn(columns, key, show))} />;
          })}
        </div>
        {storageFailed && <p className="connection-storage-error" role="status">
          {t("本机存储不可用，列设置仅在本页生效。", "Local storage is unavailable. Changes apply until you leave this page.")}
        </p>}
        <GlassDialogFooter>
          <GlassButton type="button" material="tinted" size="lg" className="apple-glass-button" icon={<RotateCcw />}
            iconPosition="start" disabled={columns.length === optionalColumns.length} onClick={() => apply(optionalColumns)}>
            {t("恢复默认", "Restore defaults")}
          </GlassButton>
          <GlassDialogClose variant="solid" className="bg-glass-primary! text-glass-primary-foreground!">
            {t("完成", "Done")}
          </GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
});

function speed(rate: number | undefined, language: Language) {
  return rate == null ? "—" : `${formatBytes(rate, language)}/s`;
}

// Keep tooltip and focus state intact when only transfer counters change.
const CloseButton = memo(function CloseButton({ id, target, closing, onClose }: {
  id: string; target: string; closing?: string | null; onClose: (id: string) => void;
}) {
  const { t } = useI18n();
  return (
    <MicroEffect effect="warm-tooltip" label={t("关闭此连接", "Close this connection")} tooltipSide="left"
      className="apple-connection-route-tooltip">
      <Button type="button" variant="ghost" size="icon-sm" className="apple-row-action" disabled={closing !== undefined || !id}
        aria-label={t(`关闭到 ${target} 的连接`, `Close connection to ${target}`)} onClick={() => onClose(id)}>
        {closing === id ? <LoaderCircle className="motion-safe:animate-spin" /> : <X />}
      </Button>
    </MicroEffect>
  );
});

type TableRow = ReturnType<typeof sortConnections>[number];

function trafficCell(key: ConnectionOrder, row: TableRow, language: Language) {
  const { item, sample, total } = row;
  if (key === "start") return <td key={key} className="connection-numeric connection-time" title={item.start}>
    {formatTimestamp(item.start, false, language) || "—"}
  </td>;
  const rate = key === "downloadRate" || key === "uploadRate";
  const value = rate ? sample?.[key] : key === "total" ? total : item[key];
  const [amount, unit] = formatBytes(value, language).split(" ");
  return (
    <td key={key} className={`connection-numeric connection-${key}`} data-inactive={rate && !value || undefined}>
      {amount}{unit && <span className="connection-unit"> {unit}{rate && "/s"}</span>}
    </td>
  );
}

const ConnectionRow = memo(function ConnectionRow({ row, columns, open, ended, closing, toggle, close }: {
  row: TableRow; columns: readonly ConnectionColumn[]; open: boolean; ended: boolean; closing?: string | null;
  toggle: (id: string) => void; close: (id: string) => void;
}) {
  const { t, language } = useI18n();
  const { item } = row;
  const target = destination(item, t("未知目标", "Unknown destination"));
  const network = item.metadata.network?.toUpperCase();
  const route = item.chains?.join(" → ");
  const rule = [item.rule, item.rulePayload].filter(Boolean).join(" · ");
  const endedLabel = t("连接已结束", "Connection ended");
  return (
    <>
      <tr className="connection-entry" data-open={open || undefined} data-ended={ended || undefined}>
        <th scope="row">
          <button type="button" className="connection-disclosure" title={target} aria-expanded={open} onClick={() => toggle(item.id)}>
            <ChevronRight aria-hidden />
            <span dir="auto">{target}</span>
          </button>
        </th>
        {columns.map((key) => {
          if (key === "network") return <td key={key} className="connection-protocol">{network ? <Badge variant="outline">{network}</Badge> : "—"}</td>;
          if (key === "chain") return <td key={key} title={route}>{route || "—"}</td>;
          if (key === "rule") return <td key={key} className="connection-rule" title={rule}>{rule || "—"}</td>;
          return trafficCell(key, row, language);
        })}
        <td>{ended
          ? <span className="connection-ended" title={endedLabel}><CircleMinus aria-hidden /><span className="sr-only">{endedLabel}</span></span>
          : <CloseButton id={item.id} target={target} closing={closing} onClose={close} />}</td>
      </tr>
      {open && <tr className="connection-detail"><td colSpan={columns.length + 2}>
        <dl>
          <dt>{t("目标地址", "Destination")}</dt><dd>{target}</dd>
          <dt>{t("目标 IP", "Destination IP")}</dt><dd>{item.metadata.destinationIP || "—"}</dd>
          <dt>{t("来源 IP", "Source IP")}</dt><dd>{item.metadata.sourceIP || "—"}</dd>
          <dt>{t(...labels.network)}</dt><dd>{[network, item.metadata.type].filter(Boolean).join(" · ") || "—"}</dd>
          <dt>{t(...labels.chain)}</dt><dd>{route || "—"}</dd>
          <dt>{t(...labels.rule)}</dt><dd>{rule || "—"}</dd>
          {ended && <><dt>{t("状态", "Status")}</dt><dd>{endedLabel}</dd></>}
        </dl>
      </td></tr>}
    </>
  );
});

export function ConnectionsView({ status }: { status: RuntimeStatus }) {
  const { t, language } = useI18n();
  const unknown = t("未知目标", "Unknown destination");
  const [filter, setFilter] = useState("");
  const [columns, setColumns] = useState(loadColumns);
  const [frozen, setFrozen] = useState<FrozenTable>();
  const scroll = useRef<HTMLDivElement>(null);
  const [requestedPage, setPage] = useState(0);
  const [expanded, setExpanded] = useState<string>();
  const [order, setOrder] = useState<ConnectionOrder>("start");
  const [descending, setDescending] = useState(true);
  const [closing, setClosing] = useState<string | null>();
  const [closeError, setCloseError] = useState("");
  const { data, error, loading, reload } = useConnections();
  // Keep the shared stream and the two summary cards live. A snapshot belongs
  // only to this proxy session and must never survive a disconnect or restart.
  const paused = status.running && frozen?.session === status.startedAt ? frozen : undefined;
  useEffect(() => {
    if (!status.running || frozen?.session !== status.startedAt) setFrozen(undefined);
  }, [status.running, status.startedAt, frozen?.session]);
  const table = paused ?? data;
  const count = table?.connections?.length ?? 0;
  const liveCount = data?.connections?.length ?? 0;
  const query = useDeferredValue(filter.trim().toLocaleLowerCase());
  const filtered = useMemo(() => {
    if (!table?.connections) return [];
    const matches = query ? table.connections.filter((item) => matchesSearch(query, destination(item, unknown), item.metadata.sourceIP,
      item.metadata.destinationIP, item.metadata.network, item.metadata.type, item.rule, item.rulePayload, item.chains?.join(" "))) : table.connections;
    return sortConnections(matches, table.rates, order, descending);
  }, [table, query, unknown, order, descending]);
  const countLabel = !paused && query ? `${filtered.length} / ${liveCount}` : liveCount;
  const direction = descending ? t("降序，切换为升序", "Descending. Switch to ascending") : t("升序，切换为降序", "Ascending. Switch to descending");

  const { page, pages, rows } = useMemo(() => connectionPage(filtered, requestedPage), [filtered, requestedPage]);
  const toggle = useCallback((id: string) => setExpanded((previous) => previous === id ? undefined : id), []);
  const minWidth = columns.reduce((width, key) => width + columnWidths[key], 200);
  useEffect(() => {
    if (requestedPage !== page) setPage(page);
  }, [requestedPage, page]);

  function showPage(next: number) {
    setPage(next);
    setExpanded(undefined);
    if (scroll.current) scroll.current.scrollTop = 0;
  }

  function sortBy(next: ConnectionOrder) {
    if (order === next) setDescending((previous) => !previous);
    else setOrder(next);
    showPage(0);
  }

  function togglePause() {
    if (paused) setFrozen(undefined);
    else if (data && status.running) {
      const time = new Date().toLocaleTimeString(language, { hourCycle: "h23" });
      setFrozen({ session: status.startedAt, time, connections: data.connections, rates: data.rates });
    }
  }

  const close = useCallback(async (id?: string) => {
    setClosing(id ?? null);
    setCloseError("");
    try {
      await runtime.closeConnection(id);
      setFrozen((snapshot) => removeFromFrozen(snapshot, status.startedAt, id));
      reload();
    } catch (error) {
      setCloseError(messageOf(error));
    } finally {
      setClosing(undefined);
    }
  }, [reload, status.startedAt]);

  return (
    <section className="apple-view connections-view" aria-label={t("活动连接", "Active connections")}>
      <div className="apple-view-toolbar apple-connection-toolbar">
        <ViewSearch query={filter} setQuery={(value) => { setFilter(value); showPage(0); }} label={t("搜索目标、来源或规则", "Search destinations, sources, or rules")} />
        <div className="apple-connection-order">
          <Select value={order} onValueChange={(value) => sortBy(value as ConnectionOrder)}>
            <SelectTrigger aria-label={t("连接排序", "Sort connections by")} className="apple-glass-button" data-glass-host="">
              <GlassLayer material="clear" tint={0.22} blur={12} swell={false} pull={false} />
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
            onClick={() => sortBy(order)} />
        </div>
        <div className="apple-view-actions">
          <span className="apple-view-count">{t(`${countLabel} 条连接`, `${countLabel} ${liveCount === 1 ? "connection" : "connections"}`)}</span>
          {!!liveCount && <GlassDialog alert>
            <GlassDialogTrigger material="tinted" className="apple-glass-button" icon={<X />}
              disabled={closing !== undefined}>{t("关闭全部", "Close all")}</GlassDialogTrigger>
            <GlassDialogContent className="connections-dialog">
              <GlassDialogTitle>{t("关闭所有连接？", "Close all connections?")}</GlassDialogTitle>
              <GlassDialogDescription>{paused
                ? t("当前经过代理的连接都会断开，包括暂停后新建立的连接。", "All live proxied connections will close, including those opened after pausing.")
                : t("当前经过代理的连接会立即断开。", "Active proxied connections will disconnect immediately.")}</GlassDialogDescription>
              <GlassDialogFooter>
                <GlassDialogClose>{t("取消", "Cancel")}</GlassDialogClose>
                <GlassDialogClose variant="destructive" onClick={() => void close()}>{t("关闭所有连接", "Close all connections")}</GlassDialogClose>
              </GlassDialogFooter>
            </GlassDialogContent>
          </GlassDialog>}
        </div>
      </div>
      <ViewError message={closeError || error} />
      {data && <div className="apple-connection-summary" aria-label={t("连接流量累计", "Total connection traffic")}>
        <GlassCard className="apple-stat-glass rounded-2xl" tint={0.14} blur={6}>
          <dl><dt><ArrowDown aria-hidden />{t("下载", "Download")}</dt><dd><MotionBytes bytes={data.downloadTotal} language={language} /></dd>
            <dd className="apple-connection-speed">{speed(data.traffic.downloadRate, language)}</dd></dl>
        </GlassCard>
        <GlassCard className="apple-stat-glass rounded-2xl" tint={0.14} blur={6}>
          <dl><dt><ArrowUp aria-hidden />{t("上传", "Upload")}</dt><dd><MotionBytes bytes={data.uploadTotal} language={language} /></dd>
            <dd className="apple-connection-speed">{speed(data.traffic.uploadRate, language)}</dd></dl>
        </GlassCard>
      </div>}
      <ViewEffect effect="gradual-blur">
        <Card className="apple-pane apple-reading-pane connections-pane">
          <CardHeader className="connections-heading">
            <CardTitle>{t("连接明细", "Connection details")}</CardTitle>
            {pages > 1 && <nav className="connections-pager" aria-label={t("连接分页", "Connection pages")}>
              <GlassButton material="tinted" size="sm" className="apple-glass-button apple-glass-icon"
                icon={<ChevronLeft />} aria-label={t("上一页", "Previous page")} disabled={!page} onClick={() => showPage(page - 1)} />
              <span aria-live="polite">{page + 1} / {pages}</span>
              <GlassButton material="tinted" size="sm" className="apple-glass-button apple-glass-icon"
                icon={<ChevronRight />} aria-label={t("下一页", "Next page")} disabled={page + 1 === pages} onClick={() => showPage(page + 1)} />
            </nav>}
            <div className="connection-table-controls">
              <GlassButton material="tinted" size="sm" className="apple-glass-button connection-pause"
                icon={paused ? <Play /> : <Pause />} iconPosition="start" aria-pressed={!!paused}
                disabled={!paused && (!status.running || !liveCount || closing !== undefined)} onClick={togglePause}>
                {paused ? t("恢复刷新", "Resume") : t("暂停刷新", "Pause")}
              </GlassButton>
              <ColumnPicker columns={columns} onChange={setColumns} />
            </div>
          </CardHeader>
          {paused && <p className="connection-pause-note" role="status">
            <Pause aria-hidden />
            {t(`明细已暂停于 ${paused.time}，显示 ${filtered.length} 条。上方流量仍在更新。`,
               `Table paused at ${paused.time} · ${filtered.length} shown. Traffic totals and speeds stay live.`)}
          </p>}
          <CardContent className="connections-content">
            {!filtered.length ? (
              <ViewEmpty icon={query && count ? SearchX : Cable}
                title={loading ? t("正在读取连接", "Loading connections") : query && count ? t("没有匹配的连接", "No matching connections")
                  : paused ? t("暂停时的连接已关闭", "Saved connections closed") : t("没有活动连接", "No active connections")}>
                {!status.running ? t("启动代理后，经过核心的连接会显示在这里。", "Connections routed through the proxy appear here once it is running.") :
                  loading ? t("等待代理核心返回连接状态。", "Waiting for the proxy core to report connections.") :
                  query && count ? t("试试其他地址或分流规则。", "Try a different address or rule.") :
                  paused ? t("恢复刷新后可查看新连接。", "Resume updates to see new connections.") : t("当前没有流量经过代理核心。", "No traffic is passing through the proxy core.")}
              </ViewEmpty>
            ) : (
              <WarmTooltipGroup>
                <div className="connections-scroll" ref={scroll} tabIndex={0} role="region"
                  aria-label={t("连接明细，可横向滚动", "Connection details, horizontally scrollable")}>
                  <table className="connections-table" style={{ minWidth: `calc(${minWidth}px - var(--target-shrink))` }}
                    aria-label={paused ? t("已暂停的连接明细", "Paused connection details") : t("活动连接", "Active connections")}>
                    <colgroup>
                      <col className="connection-target" />
                      {columns.map((key) => {
                        // Share spare width with long routes and rules. The target receives the remainder.
                        const share = key === "chain" || key === "rule" ? 0.23 : 0.04;
                        const width = `calc(${columnWidths[key]}px + max(0px, 100cqi - ${minWidth + 36}px) * ${share})`;
                        return <col key={key} style={{ width }} />;
                      })}
                      <col className="connection-action" />
                    </colgroup>
                    <thead>
                      <tr>
                        <th scope="col">{t("目标地址", "Destination")}</th>
                        {columns.map((key) => {
                          const label = t(...labels[key]);
                          if (key === "network" || key === "chain" || key === "rule") {
                            return <th key={key} scope="col" className={key === "network" ? "connection-protocol" : undefined}>{label}</th>;
                          }
                          return (
                            <th key={key} scope="col" className="connection-numeric"
                              aria-sort={order === key ? descending ? "descending" : "ascending" : undefined}>
                              <button type="button" aria-label={label} title={label} onClick={() => sortBy(key)}>
                                {order === key && (descending ? <ArrowDown aria-hidden /> : <ArrowUp aria-hidden />)}
                                {t(labels[key][0], columnNames[key])}
                              </button>
                            </th>
                          );
                        })}
                        <th scope="col">{t("断开", "Close")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => <ConnectionRow key={row.item.id} row={row} columns={columns}
                        open={expanded === row.item.id} toggle={toggle} close={close} closing={closing}
                        ended={!!paused && !!data && data.rates.get(row.item.id)?.start !== row.item.start} />)}
                    </tbody>
                  </table>
                </div>
              </WarmTooltipGroup>
            )}
          </CardContent>
        </Card>
      </ViewEffect>
    </section>
  );
}
