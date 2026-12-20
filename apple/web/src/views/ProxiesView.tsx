import { Activity, Check, ChevronDown, Gauge, Layers3, Network, RefreshCw, RotateCw, SearchX, Star, Zap } from "lucide-react";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useI18n } from "@/i18n";
import { messageOf, parseProfile, runtime, type Mode, type Profile, type ProxyEntry, type RuntimeStatus } from "@/runtime";
import { matchesSearch, MoreRows, ViewEmpty, ViewError, ViewSearch } from "./common";
import { ViewEffect } from "./ViewEffect";
import { BusinessStatusMark, MotionReadout } from "./BusinessEffects";
import { getConfiguredProxies, type CatalogEntry } from "./proxyCatalog";
import { canTestLatency, createLatencyQueue } from "./proxyLatency";
import { useRuntimeResource } from "./useRuntimeResource";
import { PathMap } from "../../../../src/experience/PathMap";
import { NodeComparison } from "../../../../src/NodeComparison";
import { groupResults, isProxyEndpoint, nodeViews, type NodeView } from "../../../../src/nodeLibrary";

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
const specialTypes = new Set(["direct", "reject", "rejectdrop", "compatible", "pass", "passrule", "dns", "rematch"]);
const readProxies = () => runtime.proxies();

function typeKey(type: string) { return type.toLowerCase().replace(/-/g, ""); }

// Follow the choices reported by Mihomo. A load balancer has no single exit.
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

type FavoriteAction = (id: string, name: string, enabled: boolean) => Promise<void>;

function GroupCard({ group, nodes, testNodes, query, running, initiallyOpen, inactive, reload, latency,
  favorites, onFavorite, profileID, offlineId, busy }: {
  group: CatalogEntry;
  nodes: Record<string, ProxyEntry>;
  testNodes: Record<string, ProxyEntry>;
  query: string;
  running: boolean;
  initiallyOpen: boolean;
  inactive: boolean;
  reload: () => void;
  latency: ReturnType<typeof createLatencyQueue>;
  favorites: Set<string>;
  onFavorite: FavoriteAction;
  profileID: string;
  offlineId?: string;
  busy: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(initiallyOpen);
  const openedByUser = useRef(false);
  const [limit, setLimit] = useState(perPage);
  const [selecting, setSelecting] = useState("");
  const [error, setError] = useState("");
  const [view, setView] = useState<NodeView>("source");
  const kind = typeKey(group.type);
  const canSelect = !busy && (running ? selectableTypes.has(kind) : !!offlineId && (kind === "select" || kind === "selector"));
  const expanded = open || !!query;
  const all = group.all ?? [];
  const groupId = group.type === "catalog" ? "catalog" : `group:${group.name}`;
  const batch = latency.batches.get(groupId);
  const measuring = !!batch && batch.completed < batch.total;
  const canTest = (name: string) => canTestLatency(testNodes, name);
  const translatedType = groupLabels[typeKey(group.type)];
  const groupLabel = translatedType ? t(...translatedType) : group.type || t("策略组", "Policy group");
  const matching = matchesSearch(query, group.name) ? all : all.filter((name) => matchesSearch(query, name, nodes[name]?.type));
  const { rows: visible, fastest, failures } = groupResults(matching, name => {
    const entry = Object.hasOwn(testNodes, name) ? testNodes[name] : undefined;
    return entry && !entry.all && !latency.pending.has(name) ? entry.type : undefined;
  }, latency.delays, favorites, view);
  const targets = view === "favorites" ? visible : all;
  const fastestLabel = fastest && t(`选择最快节点 ${fastest}`, `Choose fastest proxy ${fastest}`);

  async function select(name: string) {
    if (!canSelect || name === group.now || selecting) return false;
    setSelecting(name);
    setError("");
    try {
      await runtime.selectProxy(group.name, name, offlineId);
      reload();
      return true;
    } catch (error) {
      setError(messageOf(error));
      return false;
    } finally {
      setSelecting("");
    }
  }

  return (
    <Card className="apple-pane apple-group-card">
      <CardHeader className="apple-group-header">
        <CardTitle className="min-w-0">
          <Button variant="ghost" className="apple-group-toggle" aria-expanded={expanded} aria-disabled={!!query}
            onClick={() => {
              if (query) return;
              openedByUser.current = !open;
              setOpen(!open);
            }}>
            <span className="apple-view-icon"><Layers3 aria-hidden /></span>
            <span className="apple-row-copy">
              <span className="apple-row-name">{group.name}</span>
              <span className="apple-row-caption" aria-live="polite">
                {batch ? measuring
                  ? t(`测速中 ${batch.completed}/${batch.total}`, `Testing ${batch.completed}/${batch.total}`)
                  : t(`已响应 ${batch.reachable}/${batch.total}`, `${batch.reachable}/${batch.total} reachable`)
                  : <>{groupLabel} · {t(`${all.length} 个选项`, `${all.length} options`)}</>}
              </span>
            </span>
            <span className="apple-group-current" title={group.now}>{group.now || ""}</span>
            <ChevronDown aria-hidden className="apple-group-chevron" data-expanded={expanded} />
          </Button>
        </CardTitle>
        <CardAction className="apple-group-action">
          <GlassButton size="sm" material="tinted" className="apple-glass-button apple-group-test"
            icon={measuring ? <Activity /> : <Gauge />} iconPosition="start"
            disabled={busy || measuring || !targets.some(canTest)} aria-busy={measuring}
            aria-label={view === "favorites" ? t(`${group.name} 测速收藏`, `Test favorites in ${group.name}`)
              : t(`${group.name} 一键测速`, `Test all in ${group.name}`)}
            title={view === "favorites" ? t("测试收藏节点", "Test favorites") : t("测试本组全部可用节点", "Test all available nodes in this group")}
            onClick={() => latency.test(targets.filter(canTest), groupId)}>
            {view === "favorites" ? t("测速收藏", "Test favorites") : t("一键测速", "Test all")}
          </GlassButton>
        </CardAction>
      </CardHeader>
      {expanded && (
        <CardContent className="apple-group-content">
          <ViewEffect effect={openedByUser.current ? "fade-content" : "none"}>
            <ViewError message={error} />
            <div className="apple-node-tools">
              <Select value={view} onValueChange={value => { setView(value as NodeView); setLimit(perPage); }}>
                <SelectTrigger aria-label={t(`${group.name} 节点视图`, `Node view for ${group.name}`)}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectGroup>{nodeViews(t).map(([key, label]) =>
                    <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectGroup>
                </SelectContent>
              </Select>
              {kind!=="catalog" && <PathMap t={t} group={group.name} active={group.now} options={all} live={running} latency={latency.delays}
                select={canSelect?select:undefined}
                makeIndex={()=>new Map(Object.values(nodes).map(n=>[n.name,{kind:n.type,group:!!n.all,count:n.all?.length,active:n.now,
                  via:n["dialer-proxy"]}]))}/>}
              <NodeComparison t={t} profileId={profileID} group={group.name} selected={group.now} favorites={favorites} delays={latency.delays}
                eligible={[...new Set(matching.filter(n=>canTest(n) && !testNodes[n].all && isProxyEndpoint(n,testNodes[n].type)))]}
                unavailable={busy || !!selecting || !!latency.pending.size} measure={latency.compare} useNode={canSelect?select:undefined}/>
              {!measuring && fastest && canSelect && <Button type="button" className="apple-row-action"
                variant="ghost" size="sm" aria-label={fastestLabel} disabled={!!selecting || fastest === group.now}
                onClick={() => void select(fastest)}>
                <Zap data-icon="inline-start" />
                <span className="truncate">{t("最快", "Fastest")} · {fastest}</span>
                <span>{latency.delays.get(fastest)} ms</span>
              </Button>}
              {!measuring && failures.length > 0 && <Button type="button" variant="ghost" size="sm" className="apple-row-action"
                disabled={busy} onClick={() => latency.test(failures, groupId)}>
                <RotateCw data-icon="inline-start" />{t("重测失败", "Retry failed")} · {failures.length}
              </Button>}
            </div>
            {inactive && <p className="apple-view-note">{t(
              "GLOBAL 当前未使用此组。请先在 GLOBAL 中选择此组或对应的上级策略组。",
              "GLOBAL is not using this group. Select this group or its parent in GLOBAL first.",
            )}</p>}
            {visible.length ? (
              <ul className="apple-view-list" aria-label={t(`${group.name} 节点`, `${group.name} nodes`)}>
                {visible.slice(0, limit).map((name) => {
                  const node = nodes[name];
                  const selected = name === group.now;
                  const measured = latency.delays.get(name);
                  const delay = measured ?? node?.history?.at(-1)?.delay;
                  const isTesting = latency.pending.has(name);
                  const testable = canTest(name);
                  const favorite = favorites.has(name);
                  return (
                    <li className="apple-view-row apple-node-row" key={name}>
                      <button type="button" className="apple-node-choice" aria-label={name} title={name}
                        aria-pressed={selected} disabled={!canSelect} aria-disabled={!!selecting || !canSelect}
                        aria-busy={selecting === name} onClick={() => void select(name)}>
                        <span className="apple-row-copy">
                          <span className="apple-row-name">{name}</span>
                          {node?.type && <span className="apple-row-caption">{node.type}{node.udp ? " · UDP" : ""}</span>}
                        </span>
                        {selecting === name && <BusinessStatusMark status="running" />}
                        {selected && <span className="apple-node-selected" aria-hidden>
                          <Check /><span>{t("已选", "Selected")}</span>
                        </span>}
                        <span className="apple-node-status" aria-live="polite">
                          {isTesting ? <><BusinessStatusMark status="running" /><span className="sr-only">{t("测速中", "Testing latency")}</span></> : (
                            <span className="apple-node-status-result">
                              {measured != null && <BusinessStatusMark status={measured > 0 ? "done" : "failed"} />}
                              {delay == null ? <span className="text-muted-foreground">—</span> : delay > 0 ? <span
                                className={delay < 250 ? "text-success" : "text-warning"}>{delay} ms</span> : <span className="text-warning">{t("未响应", "No response")}</span>}
                            </span>
                          )}
                        </span>
                      </button>
                      <Button type="button" variant="ghost" size="icon-sm" className="apple-row-action apple-node-favorite"
                        disabled={busy || !profileID} aria-pressed={favorite}
                        aria-label={favorite ? t(`取消收藏 ${name}`, `Unfavorite ${name}`) : t(`收藏 ${name}`, `Favorite ${name}`)}
                        onClick={() => {
                          setError("");
                          void onFavorite(profileID, name, !favorite).catch(error => setError(messageOf(error)));
                        }}>
                        <Star fill={favorite ? "currentColor" : "none"} />
                      </Button>
                      {testable && <Button type="button" variant="ghost" size="icon-sm" className="apple-row-action apple-node-test"
                        disabled={isTesting} aria-label={t(`测试 ${name} 延迟`, `Test latency for ${name}`)}
                        onClick={() => latency.test([name])}><Gauge /></Button>}
                    </li>
                  );
                })}
              </ul>
            ) : !group.pendingMembers && <p className="apple-view-note">{view === "favorites"
              ? t("点节点旁的星标添加收藏。", "Click the star beside a node to add a favorite.")
              : view === "failed" ? t("暂无失败的节点。", "No failed proxies.")
                : t("此策略组当前没有匹配的节点。", "This group has no matching nodes.")}</p>}
            {group.pendingMembers && <p className="apple-view-note">{t("连接后由内核加载剩余的节点和筛选条件。", "Mihomo resolves remaining nodes and filters after connection.")}</p>}
            <MoreRows remaining={visible.length - limit} showMore={() => setLimit((value) => value + perPage)} />
          </ViewEffect>
        </CardContent>
      )}
    </Card>
  );
}

export function ProxiesView({ status, profile, mode, busy, onFailover, onFavorite }: {
  status: RuntimeStatus; profile?: Profile; mode?: Mode; busy: boolean; onFailover: (group: string) => Promise<void>;
  onFavorite: FavoriteAction;
}) {
  const { t } = useI18n();
  const [filter, setFilter] = useState("");
  const [changeError, setChangeError] = useState("");
  const scope = `${profile?.id ?? ""}:${profile?.updatedAt ?? ""}:${status.startedAt ?? ""}`;
  const offlineId = !status.running && status.platform === "macos" ? profile?.id : undefined;
  const favorites = useMemo(() => new Set(profile?.favoriteNodes), [profile?.favoriteNodes]);
  const readSaved = useMemo(() => () => runtime.savedSelections(offlineId!), [offlineId]);
  const saved = useRuntimeResource(readSaved, !!offlineId, 0, scope);
  const latency = useMemo(() => createLatencyQueue((name) => runtime.testProxy(name, offlineId)),
    [scope, status.running, offlineId, profile?.content]);
  useSyncExternalStore(latency.subscribe, latency.snapshot);
  const configured = useMemo(() => {
    try {
      return getConfiguredProxies(profile ? parseProfile(profile.content) : undefined);
    } catch {
      return getConfiguredProxies();
    }
  }, [profile?.content]);
  const { data, error, loading, reload } = useRuntimeResource(readProxies, status.running, 2_500, scope);
  const live = Boolean(data && status.running);
  const liveNodes = live && data ? data.proxies : {};
  const groupSource = live ? liveNodes : configured.proxies;
  const proxies = live ? { ...configured.proxies, ...liveNodes } : { ...configured.proxies };
  if (!live && saved.data?.selections) for(const [key,name] of Object.entries(saved.data.selections)){
    const entry = Object.hasOwn(proxies,key)?proxies[key]:undefined;
    if(entry?.all?.includes(name))proxies[key]={...entry,now:name};
  }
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
  const eligible = Object.values(groupSource).filter((group: CatalogEntry) => {
    if (group.hidden || !["select", "selector"].includes(typeKey(group.type)) || !group.all) return false;
    let count = 0;
    return group.all.some((name) => {
      const member = Object.hasOwn(groupSource, name) ? groupSource[name] : undefined;
      return member && !member.all && !specialTypes.has(typeKey(member.type)) && ++count >= 2;
    });
  });
  const chosen = profile?.failoverGroup;
  const missing = !!chosen && !eligible.some(({ name }) => name === chosen);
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
      {status.platform === "macos" && profile && (eligible.length > 0 || chosen) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-[1_1_16rem]">
            <strong className="text-sm">{t("节点故障切换", "Node failover")}</strong>
            <p className="apple-view-note">{missing
              ? t("原策略组暂不可用，请选择其他组。", "The saved group is unavailable. Choose another group.")
              : t("选定策略组后，连续连接失败时可切换到同组其他可用代理。不会切到直连。",
                  "After repeated failures, switch to another working proxy in the selected group. Never switch to DIRECT.")}</p>
          </div>
          <Select disabled={busy || loading} value={chosen ? "group:" + chosen : "default"}
            onValueChange={(value) => {
              setChangeError("");
              void onFailover(value === "default" ? "" : value.slice(6)).catch((err) => setChangeError(messageOf(err)));
            }}>
            <SelectTrigger aria-label={t("节点故障切换", "Node failover")} className="w-48 max-w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="end" className="max-w-[80vw]">
              <SelectGroup>
                <SelectItem value="default">{t("按配置", "Profile default")}</SelectItem>
                {missing && <SelectItem disabled value={"group:" + chosen}>{chosen}</SelectItem>}
                {eligible.map(({ name }) => <SelectItem key={name} value={"group:" + name}>{name}</SelectItem>)}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      )}
      <ViewError message={changeError || error || saved.error} />
      {global && live && !error && <p className="apple-view-note wrap-anywhere" role="status">
        {!liveNodes.GLOBAL?.all ? t("内核未返回 GLOBAL 策略组，无法确认全局出口。", "Mihomo did not return the GLOBAL group. The global route is unknown.") : (
          <>
            <strong className="text-foreground">{path.join(" → ")}</strong>
            {" · "}
            {direct ? t("当前为直连，请选择代理节点。", "Traffic is direct. Select a node to use a proxy.")
              : rejected ? t("当前拒绝连接，请选择其他节点。", "Connections are blocked. Select a different node.")
                : t("全局模式使用 GLOBAL 选中的节点或策略组。", "Global mode uses the node or group selected in GLOBAL.")}
          </>
        )}
      </p>}
      {!status.running && Boolean(cards.length) && <p className="apple-view-note">{offlineId
        ? t("未连接时也能测速和预选手动组的节点。", "Test latency or preselect a node in a manual group while offline.")
        : status.platform === "web" ? t("请在应用中测试延迟。", "Open the app to test latency.")
          : t("连接后可切换可用节点并测试延迟。", "Connect to select proxies and test latency.")}</p>}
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
              const choices = saved.data?.selections;
              const preferred = choices && Object.hasOwn(choices, group.name) ? choices[group.name] : undefined;
              const shown = !catalog && preferred && group.all?.includes(preferred) ? { ...group, now: preferred } : group;
              return (
                <GroupCard key={`${scope}:${inPath}:${catalog ? "catalog" : group.name}`} group={shown} nodes={proxies}
                  favorites={favorites} onFavorite={onFavorite} busy={busy} profileID={profile?.id ?? ""} offlineId={offlineId}
                  testNodes={offlineId ? configured.proxies : liveNodes} query={query} running={live} inactive={resolvedGlobal && !catalog && !inPath}
                  initiallyOpen={index === 0 || catalog || inPath} reload={offlineId ? saved.reload : reload} latency={latency} />
              );
            })}
          </div>
        )}
      </ViewEffect>
    </section>
  );
}
