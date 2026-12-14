import { Activity, Check, ChevronDown, Gauge, Layers3, LoaderCircle, Network, RefreshCw, SearchX } from "lucide-react";
import { useMemo, useState } from "react";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { messageOf, parseProfile, runtime, type Profile, type ProxyEntry, type RuntimeStatus } from "@/runtime";
import { matchesSearch, MoreRows, ViewEmpty, ViewError, ViewSearch } from "./common";
import { useRuntimeResource } from "./useRuntimeResource";

const perPage = 40;
const selectableTypes = new Set(["selector", "select", "urltest", "fallback"]);
const groupLabels: Record<string, string> = {
  fallback: "故障转移", loadbalance: "负载均衡", relay: "链式代理", selector: "手动选择", urltest: "最低延迟", select: "手动选择",
};
const readProxies = () => runtime.proxies();

function typeKey(type: string) { return type.toLowerCase().replace(/-/g, ""); }

function getConfiguredProxies(profile?: Profile): Record<string, ProxyEntry> {
  if (!profile) return {};
  try {
    const config = parseProfile(profile.content);
    const nodes = (config.proxies ?? []).map(({ name, type }) => [name, { name, type: type ?? "" }] as const);
    const groups = (config["proxy-groups"] ?? []).map(({ name, type, proxies }) => [name, {
      name, type: typeof type === "string" ? type : "", all: Array.isArray(proxies) ? proxies.filter((proxy) => typeof proxy === "string") : [],
    }] as const);
    return Object.fromEntries([...nodes, ...groups]);
  } catch {
    return {};
  }
}

function GroupCard({ group, nodes, query, running, initiallyOpen, reload }: {
  group: ProxyEntry; nodes: Record<string, ProxyEntry>; query: string; running: boolean; initiallyOpen: boolean; reload: () => void;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const [limit, setLimit] = useState(perPage);
  const [selecting, setSelecting] = useState("");
  const [testing, setTesting] = useState<string[]>([]);
  const [delays, setDelays] = useState<Record<string, number>>({});
  const [error, setError] = useState("");
  const canSelect = running && selectableTypes.has(typeKey(group.type));
  const expanded = open || !!query;
  const all = group.all ?? [];
  const visible = matchesSearch(query, group.name) ? all : all.filter((name) => matchesSearch(query, name, nodes[name]?.type));

  async function select(name: string) {
    setSelecting(name);
    setError("");
    try {
      await runtime.selectProxy(group.name, name);
      reload();
    } catch (error) {
      setError(messageOf(error));
    } finally {
      setSelecting("");
    }
  }

  async function test(name: string) {
    setTesting((pending) => [...pending, name]);
    try {
      const { delay } = await runtime.testProxy(name);
      setDelays((existing) => ({ ...existing, [name]: delay }));
    } catch {
      setDelays((existing) => ({ ...existing, [name]: 0 }));
    } finally {
      setTesting((pending) => pending.filter((item) => item !== name));
    }
  }

  return (
    <Card className="apple-pane apple-group-card">
      <CardHeader className="apple-group-header">
        <CardTitle>
          <Button variant="ghost" className="apple-group-toggle" aria-expanded={expanded} aria-disabled={!!query}
            onClick={() => { if (!query) setOpen(!open); }}>
            <span className="apple-view-icon"><Layers3 aria-hidden /></span>
            <span className="apple-row-copy">
              <span className="apple-row-name">{group.name}</span>
              <span className="apple-row-caption">{groupLabels[typeKey(group.type)] || group.type || "策略组"} · {all.length} 个选项</span>
            </span>
            <span className="apple-group-current" title={group.now}>{group.now || ""}</span>
            <ChevronDown aria-hidden className="apple-group-chevron" data-expanded={expanded} />
          </Button>
        </CardTitle>
      </CardHeader>
      {expanded && (
        <CardContent className="apple-group-content">
          <ViewError message={error} />
          {visible.length ? (
            <ul className="apple-view-list" aria-label={`${group.name} 节点`}>
              {visible.slice(0, limit).map((name) => {
                const node = nodes[name];
                const selected = name === group.now;
                const delay = delays[name] ?? node?.history?.at(-1)?.delay;
                const isTesting = testing.includes(name);
                return (
                  <li className="apple-view-row apple-node-row" key={name}>
                    <span className="apple-row-copy">
                      <span className="apple-row-name">{name}</span>
                      {node?.type && <span className="apple-row-caption">{node.type}{node.udp ? " · UDP" : ""}</span>}
                    </span>
                    <span className="apple-node-status" aria-live="polite">
                      {isTesting ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-label="测速中" /> :
                        delay == null ? <span className="text-muted-foreground">—</span> : delay > 0 ? <span
                          className={delay < 250 ? "text-success" : "text-warning"}>{delay} ms</span> : <span className="text-warning">未响应</span>}
                    </span>
                    <div className="apple-view-actions">
                      {running && <Button variant="ghost" size="icon" className="apple-row-action" disabled={isTesting} aria-label={`测试 ${name} 延迟`}
                        onClick={() => void test(name)}><Gauge /></Button>}
                      {selected ? <Badge variant="secondary"><Check data-icon="inline-start" />当前</Badge> : canSelect &&
                        <Button variant="outline" size="sm" className="apple-row-action" disabled={!!selecting} aria-label={`选择 ${name}`}
                          onClick={() => void select(name)}>{selecting === name ? "切换中" : "选择"}</Button>}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : <p className="apple-view-note">{running ? "此策略组当前没有可用节点。" : "远程节点集将在代理启动后加载。"}</p>}
          <MoreRows remaining={visible.length - limit} showMore={() => setLimit((value) => value + perPage)} />
        </CardContent>
      )}
    </Card>
  );
}

export function ProxiesView({ status, profile }: { status: RuntimeStatus; profile?: Profile }) {
  const [filter, setFilter] = useState("");
  const scope = `${profile?.id ?? ""}:${profile?.updatedAt ?? ""}:${status.startedAt ?? ""}`;
  const configured = useMemo(() => getConfiguredProxies(profile), [profile]);
  const { data, error, loading, reload } = useRuntimeResource(readProxies, status.running, 2_500, scope);
  const live = !!data && status.running;
  const proxies = live ? data.proxies : configured;
  const groups = Object.values(proxies).filter((proxy) => proxy.all && (proxy.name !== "GLOBAL" || status.mode === "global"));
  const configuredOrder = new Map(Object.values(configured).filter((proxy) => proxy.all).map((proxy, index) => [proxy.name, index]));
  groups.sort((first, second) => (configuredOrder.get(first.name) ?? Number.MAX_SAFE_INTEGER) -
    (configuredOrder.get(second.name) ?? Number.MAX_SAFE_INTEGER));
  const query = filter.trim().toLocaleLowerCase();
  const filtered = groups.filter((group) => matchesSearch(query, group.name) ||
    group.all?.some((name) => matchesSearch(query, name, proxies[name]?.type)));

  return (
    <section className="apple-view" aria-label="代理策略组">
      <div className="apple-view-toolbar">
        <ViewSearch query={filter} setQuery={setFilter} label="搜索策略组或节点" />
        <div className="apple-view-actions">
          <span className="apple-view-count">{groups.length} 个策略组</span>
          {status.running && <GlassButton material="tinted" className="apple-glass-button apple-glass-icon"
            aria-label="刷新代理策略组" disabled={loading} onClick={reload}
            icon={<RefreshCw className={loading ? "motion-safe:animate-spin" : undefined} />} />}
        </div>
      </div>
      <ViewError message={error} />
      {!status.running && !!groups.length && <p className="apple-view-note">连接后可切换可用节点并测试延迟。</p>}
      {loading && !groups.length ? <ViewEmpty icon={Activity} title="正在读取策略组">等待代理核心返回节点状态。</ViewEmpty> :
        !groups.length ? <ViewEmpty icon={Network} title={profile ? "没有可用的策略组" : "先导入一份配置"}>
          {profile ? "启动代理后，可在此查看核心加载的策略组。" : "配置中定义的策略组与节点会显示在这里。"}
        </ViewEmpty> : !filtered.length ? <ViewEmpty icon={SearchX} title="没有匹配的节点">试试其他策略组或节点名称。</ViewEmpty> :
          filtered.map((group, index) => <GroupCard key={`${scope}:${group.name}`} group={group} nodes={proxies} query={query}
            running={live} initiallyOpen={index === 0} reload={reload} />)}
    </section>
  );
}
