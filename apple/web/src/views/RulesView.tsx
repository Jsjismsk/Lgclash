import { ListChecks, RefreshCw, SearchX } from "lucide-react";
import { useMemo, useState } from "react";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { parseProfile, runtime, type Profile, type Rule, type RuntimeStatus } from "@/runtime";
import { matchesSearch, MoreRows, ViewEmpty, ViewError, ViewSearch } from "./common";
import { useRuntimeResource } from "./useRuntimeResource";

const readRules = () => runtime.rules();
const pageSize = 80;

function profileRules(profile?: Profile): Rule[] {
  if (!profile) return [];
  try {
    return (parseProfile(profile.content).rules ?? []).filter((rule) => typeof rule === "string").map((rule) => {
      // Nested logical rules contain their own comma-separated clauses.
      const parts: string[] = [];
      let start = 0;
      let nesting = 0;
      for (let index = 0; index < rule.length; index++) {
        if (rule[index] === "(") nesting++;
        if (rule[index] === ")" && nesting > 0) nesting--;
        if (rule[index] === "," && nesting === 0) {
          parts.push(rule.slice(start, index).trim());
          start = index + 1;
        }
      }
      parts.push(rule.slice(start).trim());
      const [type, payload, proxy] = parts;
      return { type, payload: proxy ? payload : "", proxy: proxy || payload || "" };
    });
  } catch {
    return [];
  }
}

export function RulesView({ status, profile }: { status: RuntimeStatus; profile?: Profile }) {
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const configured = useMemo(() => profileRules(profile), [profile]);
  const scope = `${profile?.id ?? ""}:${profile?.updatedAt ?? ""}:${status.startedAt ?? ""}`;
  const { data, error, loading, reload } = useRuntimeResource(readRules, status.running, 0, scope);
  const rules = data?.rules ?? configured;
  const query = filter.trim().toLocaleLowerCase();
  const visible = rules.map((entry, index) => ({ entry, index })).filter(({ entry }) =>
    matchesSearch(query, entry.type, entry.payload, entry.proxy));

  return (
    <section className="apple-view" aria-label="分流规则">
      <div className="apple-view-toolbar">
        <ViewSearch query={filter} label="搜索规则或目标策略" setQuery={(value) => { setFilter(value); setLimit(pageSize); }} />
        <div className="apple-view-actions">
          <span className="apple-view-count">{rules.length} 条规则</span>
          {status.running && <GlassButton material="tinted" className="apple-glass-button apple-glass-icon"
            aria-label="刷新分流规则" disabled={loading} onClick={reload}
            icon={<RefreshCw className={loading ? "motion-safe:animate-spin" : undefined} />} />}
        </div>
      </div>
      <ViewError message={error} />
      {!data && !!rules.length && <p className="apple-view-note">正在查看配置中声明的规则。</p>}
      {!visible.length ? (
        <ViewEmpty icon={rules.length ? SearchX : ListChecks} title={loading ? "正在读取规则" : rules.length ? "没有匹配的规则" : "没有可用的分流规则"}>
          {rules.length ? "试试其他域名、规则类型或策略名称。" : "导入或启动含有规则的配置后，即可查看分流顺序。"}
        </ViewEmpty>
      ) : (
        <Card className="apple-pane apple-reading-pane">
          <CardHeader><CardTitle>匹配顺序</CardTitle></CardHeader>
          <CardContent className="apple-view-card-list">
            <ol className="apple-view-list">
              {visible.slice(0, limit).map(({ entry, index }) => (
                <li className="apple-view-row apple-rule-row" key={index} value={index + 1}>
                  <span className="apple-rule-index" aria-hidden>{index + 1}</span>
                  <span className="apple-row-copy">
                    <span className="apple-row-name apple-rule-match">{entry.payload || "所有未匹配流量"}</span>
                    <span className="apple-row-caption">{entry.type}</span>
                  </span>
                  <Badge variant="secondary" className="apple-rule-target" title={entry.proxy}>{entry.proxy}</Badge>
                </li>
              ))}
            </ol>
            <MoreRows remaining={visible.length - limit} showMore={() => setLimit((value) => value + pageSize)} />
          </CardContent>
        </Card>
      )}
    </section>
  );
}
