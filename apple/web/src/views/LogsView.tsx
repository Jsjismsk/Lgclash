import { ListFilter, Pause, Play, ScrollText, SearchX } from "lucide-react";
import { useState } from "react";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { GlassTabs } from "@/components/liquid-glass/glass-tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { runtime, type LogEntry, type RuntimeStatus } from "@/runtime";
import { matchesSearch, MoreRows, ViewEmpty, ViewError, ViewSearch } from "./common";
import { useRuntimeResource } from "./useRuntimeResource";

const readLogs = () => runtime.logs();
const pageSize = 80;
const levelOptions = [
  { value: "all", label: "全部" }, { value: "info", label: "信息" }, { value: "warning", label: "警告" },
  { value: "error", label: "错误" }, { value: "debug", label: "调试" },
];
const clock = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });

function levelKey(level: string) {
  const key = level.toLowerCase();
  if (key === "warn") return "warning";
  if (["fatal", "critical", "panic"].includes(key)) return "error";
  if (["trace", "verbose"].includes(key)) return "debug";
  return key;
}

export function LogsView({ status }: { status: RuntimeStatus }) {
  const [level, setLevel] = useState("all");
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const [paused, setPaused] = useState<LogEntry[]>();
  const { data, error, loading, reload } = useRuntimeResource(readLogs, !paused && status.platform !== "web", 1_650, status.platform);
  const logs = paused ?? data ?? [];
  const query = filter.trim().toLocaleLowerCase();
  const filtered = logs.map((entry, index) => ({ entry, index, normalized: levelKey(entry.level) }))
    .filter(({ entry, normalized }) => (level === "all" || level === normalized) && matchesSearch(query, entry.message, entry.level))
    .sort((first, second) => second.entry.time - first.entry.time || second.index - first.index);

  return (
    <section className="apple-view" aria-label="核心日志">
      <div className="apple-view-toolbar">
        <ViewSearch query={filter} label="搜索日志内容" setQuery={(value) => { setFilter(value); setLimit(pageSize); }} />
        <div className="apple-view-actions">
          <span className="apple-view-count">{paused ? "已暂停" : `${logs.length} 条日志`}</span>
          <GlassButton material="tinted" className="apple-glass-button apple-glass-icon" icon={paused ? <Play /> : <Pause />}
            aria-label={paused ? "继续刷新日志" : "暂停刷新日志"}
            disabled={status.platform === "web" || loading} onClick={() => {
              if (paused) { setPaused(undefined); reload(); }
              else setPaused(logs);
            }} />
        </div>
      </div>
      <div className="apple-log-filters">
        <ListFilter aria-hidden />
        <GlassTabs size="sm" className="apple-glass-segments" aria-label="日志级别" highlightClassName="bg-glass-highlight" options={levelOptions} value={level} onValueChange={(value) => {
          setLevel(value);
          setLimit(pageSize);
        }} />
      </div>
      <ViewError message={paused ? undefined : error} />
      {!filtered.length ? (
        <ViewEmpty icon={logs.length ? SearchX : ScrollText} title={logs.length ? "没有匹配的日志" : loading ? "正在读取日志" : "暂无核心日志"}>
          {logs.length ? "试试其他关键词或日志级别。" : "代理核心写入的运行与诊断信息会显示在这里。"}
        </ViewEmpty>
      ) : (
        <Card className="apple-pane apple-reading-pane">
          <CardHeader><CardTitle>运行记录</CardTitle></CardHeader>
          <CardContent className="apple-view-card-list">
            <ol className="apple-view-list">
              {filtered.slice(0, limit).map(({ entry, index, normalized }) => (
                <li className="apple-view-row apple-log-row" key={`${entry.time}:${index}`}>
                  <time className="apple-log-time">{Number.isFinite(entry.time) ? clock.format(entry.time) : "—"}</time>
                  <Badge variant={normalized === "error" ? "destructive" : "outline"}>
                    {levelOptions.find((option) => option.value === normalized)?.label || entry.level}
                  </Badge>
                  <code className="apple-log-message">{entry.message}</code>
                </li>
              ))}
            </ol>
            <MoreRows remaining={filtered.length - limit} showMore={() => setLimit((value) => value + pageSize)} />
          </CardContent>
        </Card>
      )}
    </section>
  );
}
