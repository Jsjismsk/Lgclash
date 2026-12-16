import { Activity, Check, ChevronDown, Gauge, Layers3, Network, RefreshCw, SearchX } from "lucide-react";
import { useDeferredValue, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useI18n } from "@/i18n";
import { isDesktop, messageOf, parseProfile, runtime, type Mode, type Profile, type ProxyEntry, type RuntimeStatus } from "@/runtime";
import { matchesSearch, MoreRows, ViewEmpty, ViewError, ViewSearch } from "./common";
import { ViewEffect } from "./ViewEffect";
import { BusinessStatusMark, MotionReadout } from "./BusinessEffects";
import { getConfiguredProxies, policyIcon, type CatalogEntry } from "./proxyCatalog";
import { GroupIcon } from "../../../../src/GroupIcon";
import { GroupPin, useGroupPins, type PinAction } from "../../../../src/GroupPin";
import { canTestLatency, createLatencyQueue } from "./proxyLatency";
import { useRuntimeResource } from "./useRuntimeResource";

const perPage = 40;
const defaultGroupIcon = <Layers3 aria-hidden />;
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

function GroupCard({ group, icon, pinned, onPin, nodes, testNodes, query, running, initiallyOpen, inactive, reload, latency }: {
  group: CatalogEntry;
  icon?: string;
  pinned: boolean;
  onPin?: PinAction;
  nodes: Record<string, ProxyEntry>;
  testNodes: Record<string, ProxyEntry>;
  query: string;
  running: boolean;
  initiallyOpen: boolean;
  inactive: boolean;
  reload: () => void;
  latency: ReturnType<typeof createLatencyQueue>;
}) {
  const { t } = useI18n();
  const panelId = useId();
  const [open, setOpen] = useState(initiallyOpen);
  const openedByUser = useRef(false);
  const [limit, setLimit] = useState(perPage);
  const [selecting, setSelecting] = useState("");
  const [error, setError] = useState("");
  const canSelect = running && selectableTypes.has(typeKey(group.type));
  const expanded = open || !!query;
  const all = group.all ?? [];
  const groupId = group.type === "catalog" ? "catalog" : `group:${group.name}`;
  const batch = latency.batches.get(groupId);
  const measuring = !!batch && batch.completed < batch.total;
  const canTest = (name: string) => canTestLatency(testNodes, name);
  const translatedType = groupLabels[typeKey(group.type)];
  const groupLabel = translatedType ? t(...translatedType) : group.type || t("策略组", "Policy group");
  const visible = matchesSearch(query, group.name) ? all : all.filter((name) => matchesSearch(query, name, nodes[name]?.type));

  async function select(name: string) {
    if (!canSelect || name === group.now || selecting) return;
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

  return (
    <Card className="apple-pane apple-group-card" data-pinned={pinned || undefined}>
      <CardHeader className="apple-group-header">
        <CardTitle className="min-w-0">
          <Button type="button" variant="ghost" className="apple-group-toggle" aria-expanded={expanded}
            aria-controls={expanded ? panelId : undefined} aria-disabled={!!query} data-current={!!group.now || undefined}
            onClick={() => {
              if (query) return;
              openedByUser.current = !open;
              setOpen(!open);
            }}>
            <GroupIcon className="apple-view-icon" source={icon} loader={runtime.groupIcon} connected={running}>
              {defaultGroupIcon}
            </GroupIcon>
            <span className="apple-row-copy">
              <span className="apple-row-name" title={group.name}>{group.name}</span>
              <span className="apple-row-caption" aria-live="polite">
                {batch ? measuring
                  ? t(`测速中 ${batch.completed}/${batch.total}`, `Testing ${batch.completed}/${batch.total}`)
                  : t(`已响应 ${batch.reachable}/${batch.total}`, `${batch.reachable}/${batch.total} reachable`)
                  : <>{groupLabel} · {t(`${all.length} 个选项`, all.length === 1 ? "1 option" : `${all.length} options`)}</>}
              </span>
            </span>
            {group.now && <span className="apple-group-current" title={group.now}>
              <Check aria-hidden />
              <span className="sr-only">{t("已选节点", "Selected proxy")} </span>
              <span className="truncate">{group.now}</span>
            </span>}
            <ChevronDown aria-hidden className="apple-group-chevron" data-expanded={expanded} />
          </Button>
        </CardTitle>
        <CardAction className="apple-group-action">
          <GroupPin name={group.name} pinned={pinned} onPin={onPin} t={t} />
          <GlassButton size="md" material="tinted" className="apple-glass-button apple-group-test"
            icon={measuring ? <Activity /> : <Gauge />} iconPosition="start"
            disabled={measuring || !all.some(canTest)} aria-busy={measuring}
            aria-label={t(`${group.name} 一键测速`, `Test all in ${group.name}`)}
            title={t("测试本组全部可用节点", "Test all available nodes in this group")}
            onClick={() => latency.test(all.filter(canTest), groupId)}>
            <span className="apple-group-test-label">{t("一键测速", "Test all")}</span>
          </GlassButton>
        </CardAction>
      </CardHeader>
      {expanded && (
        <CardContent id={panelId} className="apple-group-content">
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
                  const measured = latency.delays.get(name);
                  const delay = measured ?? node?.history?.at(-1)?.delay;
                  const isTesting = latency.pending.has(name);
                  const testable = canTest(name);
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
                      {testable && <Button type="button" variant="ghost" size="icon-sm" className="apple-row-action apple-node-test"
                        disabled={isTesting} aria-label={t(`测试 ${name} 延迟`, `Test latency for ${name}`)}
                        onClick={() => latency.test([name])}><Gauge /></Button>}
                    </li>
                  );
                })}
              </ul>
            ) : !group.pendingMembers && <p className="apple-view-note">{t("此策略组当前没有匹配的节点。", "This group has no matching nodes.")}</p>}
            {group.pendingMembers && <p className="apple-view-note">{t("连接后由内核加载剩余的节点和筛选条件。", "Mihomo resolves remaining nodes and filters after connection.")}</p>}
            <MoreRows remaining={visible.length - limit} showMore={() => setLimit((value) => value + perPage)} />
          </ViewEffect>
        </CardContent>
      )}
    </Card>
  );
}

export function ProxiesView({ status, profile, mode, busy, onFailover }: {
  status: RuntimeStatus; profile?: Profile; mode?: Mode; busy: boolean; onFailover: (group: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const [filter, setFilter] = useState("");
  const { pins, revision, toggle } = useGroupPins(profile?.id);
  const [changeError, setChangeError] = useState("");
  const scope = `${profile?.id ?? ""}:${profile?.updatedAt ?? ""}:${status.startedAt ?? ""}`;
  const offlineId = !status.running && isDesktop(status.platform) ? profile?.id : undefined;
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
  const global = (status.running ? status.mode ?? mode : mode ?? status.mode) === "global";
  const standaloneLabel = t("未分组节点", "Ungrouped nodes");
  // A probe changes delays, not the group catalog. Keep the index and order
  // across progress ticks, filter edits and individual pin changes.
  const { liveNodes, proxies, groups, eligible, path, catalogGroup } = useMemo(() => {
    const liveNodes: Record<string, ProxyEntry> = live && data ? data.proxies : {};
    const groupSource = live ? liveNodes : configured.proxies;
    const proxies = live ? { ...configured.proxies, ...liveNodes } : configured.proxies;
    const path = global ? globalSelection(liveNodes) : [];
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
    const grouped = new Set<string>();
    for (const group of groups) for (const name of group.all ?? []) grouped.add(name);
    const liveLeaves = Object.values(liveNodes)
      .filter((node) => !node.all && !specialTypes.has(typeKey(node.type)))
      .map((node) => node.name);
    const standalone = [...new Set([...configured.nodes, ...liveLeaves])].filter((name) => !grouped.has(name));
    const catalogGroup: CatalogEntry = { name: standaloneLabel, type: "catalog", all: standalone };
    return { liveNodes, proxies, groups, eligible, path, catalogGroup };
  }, [live, data, configured, global, standaloneLabel]);
  const exit = path.at(-1);
  const direct = exit === "DIRECT";
  const rejected = exit === "REJECT" || exit === "REJECT-DROP";
  const resolvedGlobal = global && live && !error && !!exit && path.length > 1 && !liveNodes[exit]?.all;
  const chosen = profile?.failoverGroup;
  const missing = !!chosen && !eligible.some(({ name }) => name === chosen);
  const cards = useMemo(() => {
    const ordered = pins.order(groups);
    return catalogGroup.all?.length ? [...ordered, catalogGroup] : ordered;
  }, [pins, revision, groups, catalogGroup]);
  const query = useDeferredValue(filter.trim().toLocaleLowerCase());
  const filtered = useMemo(() => !query ? cards : cards.filter((group) =>
    matchesSearch(query, group.name) || group.all?.some((name) => matchesSearch(query, name, proxies[name]?.type))),
    [cards, query, proxies]);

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
      <ViewError message={changeError || error} />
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
        ? t("未连接时也能测速。连接后可切换节点。", "Test latency now. Connect to switch nodes.")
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
              return (
                <GroupCard key={`${scope}:${inPath}:${catalog ? "catalog" : "group:" + group.name}`} group={group} nodes={proxies}
                  pinned={!catalog && pins.has(group.name)} onPin={catalog ? undefined : toggle}
                  icon={policyIcon(group, configured)}
                  testNodes={offlineId ? configured.proxies : liveNodes} query={query} running={live} inactive={resolvedGlobal && !catalog && !inPath}
                  initiallyOpen={index === 0 || catalog || inPath} reload={reload} latency={latency} />
              );
            })}
          </div>
        )}
      </ViewEffect>
    </section>
  );
}
