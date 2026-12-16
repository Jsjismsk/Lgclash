import { useI18n } from "@/i18n";
import { ListFilter, Pause, Play, ScrollText, SearchX } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { AnimatedTitle, MicroEffect } from "@/effects/library/text-micro";
import { GlassTabs } from "@/components/liquid-glass/glass-tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { runtime, type LogEntry, type RuntimeStatus } from "@/runtime";
import { matchesSearch, MoreRows, ViewEmpty, ViewError, ViewSearch } from "./common";
import { MotionReadout } from "./BusinessEffects";
import { ViewEffect } from "./ViewEffect";
import { repeatedNodeTimeouts } from "./nodeTimeouts";
import { useRuntimeResource } from "./useRuntimeResource";

const readLogs = () => runtime.logs();
const noLogs: LogEntry[] = [];
function sameLogs(previous: LogEntry[], next: LogEntry[]) {
  return previous.length === next.length && previous.every((entry, index) => {
    const current = next[index];
    return current.time === entry.time && current.level === entry.level && current.message === entry.message;
  });
}
const pageSize = 80;
const levelOptions = [
  { value: "all", label: "全部", english: "All" }, { value: "info", label: "信息", english: "Info" }, { value: "warning", label: "警告", english: "Warning" },
  { value: "error", label: "错误", english: "Error" }, { value: "debug", label: "调试", english: "Debug" },
];

function levelKey(level: string) {
  const key = level.toLowerCase();
  if (key === "warn") return "warning";
  if (["fatal", "critical", "panic"].includes(key)) return "error";
  if (["trace", "verbose"].includes(key)) return "debug";
  return key;
}

export function LogsView({ status }: { status: RuntimeStatus }) {
  const { t, language } = useI18n();
  const clock = useMemo(() => new Intl.DateTimeFormat(language, {
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }), [language]);
  const options = levelOptions.map(({ english, ...option }) => ({ ...option, label: t(option.label, english) }));
  const [level, setLevel] = useState("all");
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const [paused, setPaused] = useState<LogEntry[]>();
  const { data, error, loading, reload } = useRuntimeResource(readLogs, !paused && status.platform !== "web", 1_650, status.platform, sameLogs);
  const logs = paused ?? data ?? noLogs;
  const query = useDeferredValue(filter.trim().toLocaleLowerCase());
  const ordered = useMemo(() => logs.map((entry, index) => ({ entry, index, normalized: levelKey(entry.level) }))
    .sort((first, second) => second.entry.time - first.entry.time || second.index - first.index), [logs]);
  const filtered = useMemo(() => level === "all" && !query ? ordered : ordered.filter(({ entry, normalized }) =>
    (level === "all" || level === normalized) && matchesSearch(query, entry.message, entry.level)), [ordered, level, query]);

  return (
    <section className="apple-view" aria-label={t("核心日志", "Core logs")}>
      <div className="apple-view-toolbar">
        <ViewSearch query={filter} label={t("搜索日志内容", "Search log messages")} setQuery={(value) => { setFilter(value); setLimit(pageSize); }} />
        <div className="apple-view-actions">
          <span className="apple-view-count">
            {paused ? <AnimatedTitle text={t("已暂停", "Paused")} effect="stroke-text" /> : (
              <MotionReadout value={logs.length} suffix={t(" 条日志", logs.length === 1 ? " entry" : " entries")}
                label={t(`${logs.length} 条日志`, `${logs.length} ${logs.length === 1 ? "entry" : "entries"}`)} />
            )}
          </span>
          <MicroEffect effect="warm-tooltip" label={paused ? t("继续刷新", "Resume updates") : t("暂停刷新", "Pause updates")} tooltipSide="top">
            <GlassButton material="tinted" className="apple-glass-button apple-glass-icon" icon={paused ? <Play /> : <Pause />}
              aria-label={paused ? t("继续刷新日志", "Resume log updates") : t("暂停刷新日志", "Pause log updates")}
              disabled={status.platform === "web" || loading} onClick={() => {
                if (paused) { setPaused(undefined); reload(); }
                else setPaused(logs);
              }} />
          </MicroEffect>
        </div>
      </div>
      <ViewEffect effect="noise" className="apple-log-filter-effect">
        <div className="apple-log-filters">
          <ListFilter aria-hidden />
          <GlassTabs size="sm" className="apple-glass-segments" aria-label={t("日志级别", "Log level")} highlightClassName="bg-glass-highlight" options={options} value={level} onValueChange={(value) => {
            setLevel(value);
            setLimit(pageSize);
          }} />
        </div>
      </ViewEffect>
      <ViewError message={paused ? undefined : error} />
      {status.platform === "macos" && status.running && !paused && !query && (level === "all" || level === "warning") &&
        repeatedNodeTimeouts(logs) && (
          <p role="status" className="apple-view-note">
            {t("同一代理节点连续超时。", "Multiple connections to the same proxy timed out. ")}
            <a className="text-primary underline underline-offset-2" href="#proxies">
              {t("前往代理页测速或设置故障切换", "Test latency or configure failover in Proxies")}
            </a>
          </p>
        )}
      {!filtered.length ? (
        <ViewEmpty icon={logs.length ? SearchX : ScrollText} title={logs.length ? t("没有匹配的日志", "No matching logs") : loading ? t("正在读取日志", "Loading logs") : t("暂无核心日志", "No core logs yet")}>
          {logs.length ? t("试试其他关键词或日志级别。", "Try a different keyword or log level.") : t("代理核心写入的运行与诊断信息会显示在这里。", "Runtime messages and diagnostics from the proxy core appear here.")}
        </ViewEmpty>
      ) : (
        <Card className="apple-pane apple-reading-pane">
          <CardHeader><CardTitle>{t("运行记录", "Log entries")}</CardTitle></CardHeader>
          <CardContent className="apple-view-card-list">
            <ol className="apple-view-list">
              {filtered.slice(0, limit).map(({ entry, index, normalized }) => (
                <li className="apple-view-row apple-log-row" key={`${entry.time}:${index}`}>
                  <time className="apple-log-time">{Number.isFinite(entry.time) ? clock.format(entry.time) : "—"}</time>
                  <Badge variant={normalized === "error" ? "destructive" : "outline"}>
                    {options.find((option) => option.value === normalized)?.label || entry.level}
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
