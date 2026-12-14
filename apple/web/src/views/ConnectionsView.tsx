import { ArrowDown, ArrowUp, Cable, LoaderCircle, SearchX, X } from "lucide-react";
import { useState } from "react";
import { GlassCard } from "@/components/liquid-glass/glass-card";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter,
  GlassDialogTitle, GlassDialogTrigger } from "@/components/liquid-glass/glass-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { messageOf, runtime, type Connection, type RuntimeStatus } from "@/runtime";
import { formatBytes, formatTimestamp, matchesSearch, MoreRows, ViewEmpty, ViewError, ViewSearch } from "./common";
import { useRuntimeResource } from "./useRuntimeResource";

const readConnections = () => runtime.connections();
const pageSize = 60;

function destination(connection: Connection) {
  const { host, destinationIP, destinationPort } = connection.metadata;
  const target = host || destinationIP || "未知目标";
  const address = target.includes(":") && !target.startsWith("[") ? `[${target}]` : target;
  return destinationPort ? `${address}:${destinationPort}` : address;
}

export function ConnectionsView({ status }: { status: RuntimeStatus }) {
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const [closing, setClosing] = useState<string>();
  const [closeError, setCloseError] = useState("");
  const { data, error, loading, reload } = useRuntimeResource(readConnections, status.running, 1_400, `${status.startedAt ?? ""}`);
  const connections = data?.connections ?? [];
  const query = filter.trim().toLocaleLowerCase();
  const filtered = connections.filter((item) => matchesSearch(query, destination(item), item.metadata.sourceIP,
    item.metadata.network, item.rule, item.rulePayload, item.chains?.join(" "))).sort((first, second) => second.start.localeCompare(first.start));

  async function close(id?: string) {
    setClosing(id ?? "all");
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
    <section className="apple-view" aria-label="活动连接">
      <div className="apple-view-toolbar">
        <ViewSearch query={filter} setQuery={(value) => { setFilter(value); setLimit(pageSize); }} label="搜索目标、来源或规则" />
        <div className="apple-view-actions">
          <span className="apple-view-count">{connections.length} 条连接</span>
          {!!connections.length && <GlassDialog alert>
            <GlassDialogTrigger material="tinted" className="apple-glass-button" icon={<X />}
              disabled={!!closing}>关闭全部</GlassDialogTrigger>
            <GlassDialogContent>
              <GlassDialogTitle>关闭所有连接？</GlassDialogTitle>
              <GlassDialogDescription>当前经过代理的连接会立即断开。</GlassDialogDescription>
              <GlassDialogFooter>
                <GlassDialogClose>取消</GlassDialogClose>
                <GlassDialogClose variant="solid" onClick={() => void close()}>关闭所有连接</GlassDialogClose>
              </GlassDialogFooter>
            </GlassDialogContent>
          </GlassDialog>}
        </div>
      </div>
      <ViewError message={closeError || error} />
      {data && <div className="apple-connection-summary" aria-label="连接流量累计">
        <GlassCard className="apple-stat-glass rounded-2xl" tint={0.14} blur={6} live>
          <dl><dt><ArrowDown aria-hidden />下载</dt><dd>{formatBytes(data.downloadTotal)}</dd></dl>
        </GlassCard>
        <GlassCard className="apple-stat-glass rounded-2xl" tint={0.14} blur={6} live>
          <dl><dt><ArrowUp aria-hidden />上传</dt><dd>{formatBytes(data.uploadTotal)}</dd></dl>
        </GlassCard>
      </div>}
      {!filtered.length ? (
        <ViewEmpty icon={query && connections.length ? SearchX : Cable}
          title={loading ? "正在读取连接" : query && connections.length ? "没有匹配的连接" : "没有活动连接"}>
          {!status.running ? "启动代理后，经过核心的连接会显示在这里。" :
            loading ? "等待代理核心返回连接状态。" : query && connections.length ? "试试其他地址或分流规则。" : "当前没有流量经过代理核心。"}
        </ViewEmpty>
      ) : (
        <Card className="apple-pane apple-reading-pane">
          <CardHeader><CardTitle>连接明细</CardTitle></CardHeader>
          <CardContent className="apple-view-card-list">
            <ul className="apple-view-list">
              {filtered.slice(0, limit).map((item) => {
                const target = destination(item);
                const route = item.chains?.join(" → ");
                const rule = [item.rule, item.rulePayload].filter(Boolean).join(" · ");
                const network = item.metadata.network?.toUpperCase();
                const startedAt = formatTimestamp(item.start);
                return (
                  <li className="apple-view-row apple-connection-row" key={item.id}>
                    <div className="apple-row-copy">
                      <span className="apple-row-name apple-connection-target">{target}</span>
                      {route && <span className="apple-row-caption" title={route}>{route}</span>}
                      {rule && <span className="apple-row-caption" title={rule}>{rule}</span>}
                      <span className="apple-row-caption apple-connection-mobile-meta">{[network, startedAt].filter(Boolean).join(" · ")}</span>
                    </div>
                    <div className="apple-connection-route">
                      {network && <Badge variant="outline">{network}</Badge>}
                      <span className="apple-row-caption">{startedAt}</span>
                    </div>
                    <div className="apple-connection-bytes">
                      <span><ArrowDown aria-label="下载" />{formatBytes(item.download)}</span>
                      <span><ArrowUp aria-label="上传" />{formatBytes(item.upload)}</span>
                    </div>
                    <Button variant="ghost" size="icon" className="apple-row-action" disabled={!!closing} aria-label={`关闭到 ${target} 的连接`}
                      onClick={() => void close(item.id)}>
                      {closing === item.id ? <LoaderCircle className="motion-safe:animate-spin" /> : <X />}
                    </Button>
                  </li>
                );
              })}
            </ul>
            <MoreRows remaining={filtered.length - limit} showMore={() => setLimit((value) => value + pageSize)} />
          </CardContent>
        </Card>
      )}
    </section>
  );
}
