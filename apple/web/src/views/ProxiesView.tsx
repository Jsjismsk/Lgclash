import { Activity, Check, ChevronDown, Gauge, Layers3, Network, RefreshCw, SearchX } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useI18n } from "@/i18n";
import { messageOf, parseProfile, runtime, type Mode, type Profile, type ProxyEntry, type RuntimeStatus } from "@/runtime";
import { matchesSearch, MoreRows, ViewEmpty, ViewError, ViewSearch } from "./common";
import { ViewEffect } from "./ViewEffect";
import { BusinessStatusMark, MotionReadout } from "./BusinessEffects";
import { getConfiguredProxies, type CatalogEntry } from "./proxyCatalog";
import { useRuntimeResource } from "./useRuntimeResource";

const perPage = 40;
const selectableTypes = new Set(["selector", "select", "urltest", "fallback"]);
const groupLabels: Record<string, [string, string]> = {
  catalog: ["独立节点", "Standalone nodes"],
  fallback: ["故障转移", "Fallback"],
  loadbalance: ["负载均衡", "Load balance"],
  relay: ["链式代理", "Relay"],
  selector: ["手动选择", "Manual selection"],
  urltest: ["最低延迟", "Lowest latency"],
  select: ["手动选择", "Manual selection"],
};
const specialTypes = new Set(["direct", "reject", "rejectdrop", "compatible", "pass", "passrule"]);
const readProxies = () => runtime.proxies();

function typeKey(type: string) { return type.toLowerCase().replace(/-/g, ""); }

// Follow the choices reported by Concord. A load balancer has no single exit.
function globalSelection(nodes: Record<string, ProxyEntry>) {
  const path = new Set<string>();
  let name: string | undefined = "GLOBAL";
  while (name && !path.has(name)) {
    path.add(name);
    const node: ProxyEntry | undefined = Object.hasOwn(nodes, name) ? nodes[name] : undefined;
    if (!node?.all || typeKey(node.type) === "loadbalance") break;
    name = node.now;
  }
  return [...path];
}

function GroupCard({ group, nodes, liveNodes, query, running, initiallyOpen, inactive, reload }: {
  group: CatalogEntry;
  nodes: Record<string, ProxyEntry>;
  liveNodes: Record<string, ProxyEntry>;
  query: string;
  running: boolean;
  initiallyOpen: boolean;
  inactive: boolean;
  reload: () => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(initiallyOpen);
  const openedByUser = useRef(false);
  const [limit, setLimit] = useState(perPage);
  const [selecting, setSelecting] = useState("");
  const [testing, setTesting] = useState<string[]>([]);
  const [delays, setDelays] = useState<Record<string, number>>({});
  const [error, setError] = useState("");
  const canSelect = running && selectableTypes.has(typeKey(group.type));
  const expanded = open || !!query;
  const all = group.all ?? [];
  const translatedType = groupLabels[typeKey(group.type)];
  const groupLabel = translatedType ? t(...translatedType) : group.type || t("策略组", "Policy group");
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
            onClick={() => {
              if (query) return;
              openedByUser.current = !open;
              setOpen(!open);
            }}>
            <span className="apple-view-icon"><Layers3 aria-hidden /></span>
            <span className="apple-row-copy">
              <span className="apple-row-name">{group.name}</span>
              <span className="apple-row-caption">{groupLabel} · {t(`${all.length} 个选项`, `${all.length} options`)}</span>
            </span>
            <span className="apple-group-current" title={group.now}>{group.now || ""}</span>
            <ChevronDown aria-hidden className="apple-group-chevron" data-expanded={expanded} />
          </Button>
        </CardTitle>
      </CardHeader>
      {expanded && (
        <CardContent className="apple-group-content">
          <ViewEffect effect={openedByUser.current ? "fade-content" : "none"}>
            <ViewError message={error} />
            {inactive && <p className="apple-view-note">{t(
              "GLOBAL 当前未使用此组。请先在 GLOBAL 中选择此组或对应的上级策略组。",
              "GLOBAL is not using this group. Select this group or its parent in GLOBAL first.",
            )}</p>}
            {visible.length ? (
              <ul className="apple-view-list" aria-label={t(`${group.name} 节点`, `${group.name} nodes`)}>
                {visible.slice(0, limit).map((name) => {
                  const node = nodes[name];
                  const selected = name === group.now;
                  const delay = delays[name] ?? node?.history?.at(-1)?.delay;
                  const isTesting = testing.includes(name);
                  const loaded = Object.hasOwn(liveNodes, name);
                  return (
                    <li className="apple-view-row apple-node-row" key={name}>
                      <span className="apple-row-copy">
                        <span className="apple-row-name">{name}</span>
                        {node?.type && <span className="apple-row-caption">{node.type}{node.udp ? " · UDP" : ""}</span>}
                      </span>
                      <span className="apple-node-status" aria-live="polite">
                        {isTesting ? <><BusinessStatusMark status="running" /><span className="sr-only">{t("测速中", "Testing latency")}</span></> : (
                          <span className="apple-node-status-result">
                            {Object.hasOwn(delays, name) && <BusinessStatusMark status={delays[name] > 0 ? "done" : "failed"} />}
                            {delay == null ? <span className="text-muted-foreground">—</span> : delay > 0 ? <span
                              className={delay < 250 ? "text-success" : "text-warning"}>{delay} ms</span> : <span className="text-warning">{t("未响应", "No response")}</span>}
                          </span>
                        )}
                      </span>
                      <div className="apple-view-actions">
                        {running && loaded && <Button variant="ghost" size="icon" className="apple-row-action" disabled={isTesting} aria-label={t(`测试 ${name} 延迟`, `Test latency for ${name}`)}
                          onClick={() => void test(name)}><Gauge /></Button>}
                        {selected ? <Badge variant="secondary"><Check data-icon="inline-start" />{t("当前", "Selected")}</Badge> : canSelect &&
                          <Button variant="outline" size="sm" className="apple-row-action" disabled={!!selecting} aria-label={t(`选择 ${name}`, `Select ${name}`)}
                            onClick={() => void select(name)}>{selecting === name ? t("切换中", "Switching") : t("选择", "Select")}</Button>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : !group.pendingMembers && <p className="apple-view-note">{t("此策略组当前没有匹配的节点。", "This group has no matching nodes.")}</p>}
            {group.pendingMembers && <p className="apple-view-note">{t("连接后由内核加载剩余的节点和筛选条件。", "Concord resolves remaining nodes and filters after connection.")}</p>}
            <MoreRows remaining={visible.length - limit} showMore={() => setLimit((value) => value + perPage)} />
          </ViewEffect>
        </CardContent>
      )}
    </Card>
  );
}

export function ProxiesView({ status, profile, mode }: { status: RuntimeStatus; profile?: Profile; mode?: Mode }) {
  const { t } = useI18n();
  const [filter, setFilter] = useState("");
  const scope = `${profile?.id ?? ""}:${profile?.updatedAt ?? ""}:${status.startedAt ?? ""}`;
  const configured = useMemo(() => {
    try {
      return getConfiguredProxies(profile ? parseProfile(profile.content) : undefined);
    } catch {
      return getConfiguredProxies();
    }
  }, [profile]);
  const { data, error, loading, reload } = useRuntimeResource(readProxies, status.running, 2_500, scope);
  const live = Boolean(data && status.running);
  const liveNodes = live && data ? data.proxies : {};
  const groupSource = live ? liveNodes : configured.proxies;
  const proxies = live ? { ...configured.proxies, ...liveNodes } : configured.proxies;
  const global = (status.running ? status.mode ?? mode : mode ?? status.mode) === "global";
  const path = global ? globalSelection(liveNodes) : [];
  const exit = path.at(-1);
  const direct = exit === "DIRECT";
  const rejected = exit === "REJECT" || exit === "REJECT-DROP";
  const resolvedGlobal = global && live && !error && !!exit && path.length > 1 && !liveNodes[exit]?.all;
  const configuredOrder = new Map(Object.values(configured.proxies).filter((proxy) => proxy.all).map((proxy, index) => [proxy.name, index]));
  path.forEach((name, index) => configuredOrder.set(name, index - path.length));
  const groups = Object.values(groupSource).filter((entry: CatalogEntry) =>
    entry.all && (entry.name === "GLOBAL" ? global : !entry.hidden));
  groups.sort((first, second) => (configuredOrder.get(first.name) ?? Number.MAX_SAFE_INTEGER) - (configuredOrder.get(second.name) ?? Number.MAX_SAFE_INTEGER));
  const grouped = new Set(groups.flatMap((group) => group.all ?? []));
  const liveLeaves = Object.values(liveNodes)
    .filter((node) => !node.all && !specialTypes.has(typeKey(node.type)))
    .map((node) => node.name);
  const standalone = [...new Set([...configured.nodes, ...liveLeaves])].filter((name) => !grouped.has(name));
  const catalogGroup: CatalogEntry = { name: t("未分组节点", "Ungrouped nodes"), type: "catalog", all: standalone };
  const cards = standalone.length ? [...groups, catalogGroup] : groups;
  const query = filter.trim().toLocaleLowerCase();
  const filtered = cards.filter((group) => matchesSearch(query, group.name) ||
    group.all?.some((name) => matchesSearch(query, name, proxies[name]?.type)));

  return (
    <section className="apple-view" aria-label={t("代理策略组", "Proxy groups")}>
      <div className="apple-view-toolbar">
        <ViewSearch query={filter} setQuery={setFilter} label={t("搜索策略组或节点", "Search groups or nodes")} />
        <div className="apple-view-actions">
          <span className="apple-view-count">
            <MotionReadout value={groups.length} suffix={t(" 个策略组", groups.length === 1 ? " group" : " groups")}
              label={t(`${groups.length} 个策略组`, `${groups.length} ${groups.length === 1 ? "group" : "groups"}`)} />
          </span>
          {status.running && <GlassButton material="tinted" className="apple-glass-button apple-glass-icon"
            aria-label={t("刷新代理策略组", "Refresh proxy groups")} disabled={loading} onClick={reload}
            icon={<RefreshCw className={loading ? "motion-safe:animate-spin" : undefined} />} />}
        </div>
      </div>
      <ViewError message={error} />
      {global && live && !error && <p className="apple-view-note wrap-anywhere" role="status">
        {!liveNodes.GLOBAL?.all ? t("内核未返回 GLOBAL 策略组，无法确认全局出口。", "Concord did not return the GLOBAL group. The global route is unknown.") : (
          <>
            <strong className="text-foreground">{path.join(" → ")}</strong>
            {" · "}
            {direct ? t("当前为直连，请选择代理节点。", "Traffic is direct. Select a node to use a proxy.")
              : rejected ? t("当前拒绝连接，请选择其他节点。", "Connections are blocked. Select a different node.")
                : t("全局模式使用 GLOBAL 选中的节点或策略组。", "Global mode uses the node or group selected in GLOBAL.")}
          </>
        )}
      </p>}
      {!status.running && Boolean(cards.length) && <p className="apple-view-note">{t("连接后可切换可用节点并测试延迟。", "Connect to select proxies and test latency.")}</p>}
      <ViewEffect effect="animated-content">
        {loading && !cards.length ? (
          <ViewEmpty icon={Activity} title={t("正在读取策略组", "Loading policy groups")}>{t("等待代理核心返回节点状态。", "Waiting for the proxy core.")}</ViewEmpty>
        ) : !cards.length ? (
          <ViewEmpty icon={Network} title={profile ? t("没有可用的节点", "No available nodes") : t("先导入一份配置", "Import a profile first")}>
            {profile
              ? t("连接后，可在此查看核心加载的策略组。", "Connect to see the groups loaded by the core.")
              : t("配置中的策略组与节点会显示在这里。", "Groups and nodes from your profile appear here.")}
          </ViewEmpty>
        ) : !filtered.length ? (
          <ViewEmpty icon={SearchX} title={t("没有匹配的节点", "No matching nodes")}>{t("试试其他策略组或节点名称。", "Try a different group or node name.")}</ViewEmpty>
        ) : (
          <div className="apple-view">
            {filtered.map((group, index) => {
              const inPath = path.includes(group.name);
              const catalog = group.type === "catalog";
              return (
                <GroupCard key={`${scope}:${inPath}:${catalog ? "catalog" : group.name}`} group={group} nodes={proxies}
                  liveNodes={liveNodes} query={query} running={live} inactive={resolvedGlobal && !catalog && !inPath}
                  initiallyOpen={index === 0 || catalog || inPath} reload={reload} />
              );
            })}
          </div>
        )}
      </ViewEffect>
    </section>
  );
}
