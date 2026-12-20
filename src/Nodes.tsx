import { createContext, memo, useCallback, useContext, useMemo, useRef, useState, type RefObject } from "react";
import {
  Accordion, AccordionHeader, AccordionItem, AccordionPanel, AccordionTrigger,
} from "@ui-sdk/react/accordion";
import {
  Activity, ChevronDown, CircleCheck, Globe2, Layers3, LocateFixed, RotateCw, Route, Shuffle, Square, Star, Waypoints, Zap,
} from "lucide-react";
import AnimatedList from "@/components/AnimatedList";
import { useAppearance } from "@/theme/appearance";
import { PageTitle } from "@/PageTitle";
import { HeaderButton } from "@/Toolbar";
import { Choices } from "@/SettingControls";
import { Button } from "@/components/ui/button";
import { PathMap } from "./experience/PathMap";
import { androidPathIndex } from "./experience/policyPath";
import { NodeComparison } from "./NodeComparison";
import { groupResults, isProxyEndpoint, nodeViews, type NodeView } from "@/nodeLibrary";
import {
  followGlass, GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator, GlassLayer,
} from "@/components/liquid-glass";
import { t } from "@/locale";
import type { DelayTest } from "@/delay";
import type { ProxyClient, ProxyGroup } from "@/proxy";
import "./Nodes.css";

const kinds: Record<string, { label: [string, string]; Icon: typeof Globe2 }> = {
  Selector: { label: ["手动选择", "Manual"], Icon: Waypoints },
  URLTest: { label: ["自动选择", "Automatic"], Icon: Zap },
  Fallback: { label: ["故障转移", "Fallback"], Icon: Route },
  LoadBalance: { label: ["负载均衡", "Load balance"], Icon: Shuffle },
};

function kindName(type: string) {
  const label = kinds[type]?.label;
  return label ? t(...label) : type;
}

function GroupIcon({ group }: { group: ProxyGroup }) {
  const [failed, setFailed] = useState("");
  const Icon = kinds[group.type]?.Icon ?? Layers3;
  return (
    <span className="grid size-8 shrink-0 place-items-center text-deep" data-glass-skip="">
      {group.icon?.startsWith("https://") && group.icon !== failed ? (
        <img
          src={group.icon} alt="" width="32" height="32" loading="lazy"
          className="size-8 object-contain" decoding="async" referrerPolicy="no-referrer"
          onError={() => setFailed(group.icon!)}
        />
      ) : <Icon size={24} strokeWidth={1.7} aria-hidden />}
    </span>
  );
}

type GroupProps = {
  client: ProxyClient;
  offsets: RefObject<Map<string, number>>;
  delay: DelayTest;
};

// Only mounted panels subscribe to delay samples. Closed groups keep their
// title, glass and icon intact while a test or another group's animation runs.
const GroupActions = createContext<GroupProps | null>(null);

export function Proxies({ client, expanded, onExpand, offsets, delay }: GroupProps & {
  expanded: string[];
  onExpand: (names: string[]) => void;
}) {
  const { groups, mode, profile } = client.status;
  const actions = useMemo(() => ({ client, offsets, delay }), [client, offsets, delay]);
  // A subscription made of links or a provider alone can expose just the
  // implicit GLOBAL selector. It also controls MATCH,GLOBAL in rule mode.
  const visible = mode === "direct" ? [] : groups.filter(group =>
    mode === "global" || !group.implicit || groups.length === 1);
  const { progress } = delay;
  const testingExpanded = progress && expanded.includes(progress.group) && visible.some(group => group.name === progress.group);

  return (
    <section className="page proxy" data-stagger="">
      <header className="page-header">
        <PageTitle>{t("代理", "Proxies")}</PageTitle>
        {progress && !testingExpanded ? (
          <div className="page-header-actions">
            <HeaderButton icon={<Square aria-hidden />} iconPosition="start"
              className="text-accent" onClick={delay.stop}>
              {t("停止测试", "Stop test")}
            </HeaderButton>
          </div>
        ) : <span className="ml-auto min-w-0 truncate text-sm text-muted">{profile?.name}</span>}
      </header>
      {delay.error && <p className="text-sm text-rose-700 dark:text-rose-300" role="alert">{delay.error}</p>}
      {visible.length === 0 ? <p className="hint">{mode === "direct"
        ? t("直连模式无需选择代理节点。", "Direct mode does not require a proxy selection.")
        : t("当前配置没有可用的策略组。", "This profile has no available proxy groups.")}</p> : (
        <GroupActions.Provider value={actions}>
          <Accordion multiple value={expanded} onValueChange={onExpand} className="proxy-groups" data-stagger="">
            {visible.map(group => (
              <GroupTile key={group.name} group={group} open={expanded.includes(group.name)} />
            ))}
          </Accordion>
        </GroupActions.Provider>
      )}
    </section>
  );
}

type PanelProps = { group: ProxyGroup; open: boolean };
const tileOptics = {
  shadow: 0, cursorLight: false, light: 0.48, bevel: 0.26,
  rim: 0.7, rimWidth: 0.6, inner: 0.18, fresnel: 0.32, reflection: 0.38, caustic: 0.2,
};
const tileSlack = { y: 256 };

const GroupTile = memo(function GroupTile({ group, open }: PanelProps) {
  const tile = useRef<HTMLDivElement>(null);
  return (
    <AccordionItem value={group.name} ref={tile} data-glass-host="" className="proxy-group"
      onOpenChange={() => { if (tile.current) followGlass(tile.current); }}>
      {/* Keep the rim at its collapsed optical scale while the panel grows. */}
      <GlassLayer material="tinted" swell={false} restHeight={60} optics={tileOptics} slack={tileSlack} />
      <AccordionHeader>
        <AccordionTrigger className="group-trigger" aria-label={group.name}>
          <GroupIcon group={group} />
          <span className="grid min-w-0 flex-1 gap-1">
            <span className="truncate">{group.name}</span>
            <span className="truncate text-xs font-normal text-muted">
              {kindName(group.type || "Selector")}
              {group.selected && ` · ${group.selected}`}
            </span>
          </span>
          <span className="count">{group.options.length}</span>
          <ChevronDown size={18} aria-hidden />
        </AccordionTrigger>
      </AccordionHeader>
      <AccordionPanel className="proxy-panel">
        <Nodes group={group} open={open} />
      </AccordionPanel>
    </AccordionItem>
  );
});

const nonEndpoints = new Set(["COMPATIBLE", "REJECT", "REJECT-DROP", "PASS", "PASS-RULE", "DNS", "REMATCH"]);

function Nodes({ group, open }: PanelProps) {
  const { client, offsets, delay } = useContext(GroupActions)!;
  const { locked, run } = client;
  const list = useRef<HTMLDivElement>(null);
  const { reduceMotion, prefs } = useAppearance();
  const rowHeight = Math.ceil(56 * Math.max(1, prefs.fontScale / 100));
  const { options, selected } = group;
  const { progress, delays } = delay;
  const testing = progress?.group === group.name;
  const profile = client.status.profile;
  const favorites = useMemo(() => new Set(profile?.favoriteNodes), [profile?.favoriteNodes]);
  const [view, setView] = useState<NodeView>("source");
  const eligible = useMemo(() => [...new Set(options.filter(name => isProxyEndpoint(name, group.types?.[name])))], [options, group.types]);
  const overview = useMemo(() => groupResults(options, name => group.types?.[name], delays, favorites, view),
    [options, group.types, delays, favorites, view]);
  const { rows, fastest, reachable, failures, favoriteCount } = overview;
  const toggleFavorite = useCallback((name: string) => {
    if (profile && !locked) void run({ action: "favoriteNode", id: profile.id, name, enabled: !favorites.has(name) });
  }, [profile, locked, run, favorites]);

  function locate() {
    const node = list.current;
    const index = rows.indexOf(selected);
    if (!node || index < 0) return;
    node.scrollTop = (index + .5) * rowHeight - node.clientHeight / 2;
  }

  if (!options.length) return <p className="hint pb-3">{t("启动代理后加载节点。", "Connect to load proxies.")}</p>;

  return (
    <div className="node-browser">
      <div className="node-heading">
        <span className="node-progress" role="status">
          {!testing ? reachable + failures.length > 0
            ? t(`可用 ${reachable} · 失败 ${failures.length}`, `${reachable} up · ${failures.length} failed`)
            : t("统一延迟", "Latency") : progress.total ? (
            <><span>{t("已测", "Tested")} </span>{progress.completed} / {progress.total}</>
          ) : t("正在准备…", "Preparing…")}
        </span>
        <GlassButtonGroup aria-label={t("代理节点", "Proxy nodes")} material="tinted" className="bg-glacier text-download">
          {rows.includes(selected) && (
            <GlassButtonGroupItem
              aria-label={`${t("定位当前节点", "Locate selected proxy")} ${selected}`}
              className="px-2! text-accent"
              onClick={locate}
            >
              <LocateFixed />
            </GlassButtonGroupItem>
          )}
          {rows.includes(selected) && <GlassButtonGroupSeparator />}
          <GlassButtonGroupItem
            className="px-2.5! disabled:opacity-100! aria-disabled:opacity-100!"
            disabled={progress ? !testing : locked || (view === "favorites" && !rows.some(name => !nonEndpoints.has(name)))}
            onClick={() => testing ? delay.stop() : void delay.test(group.name, "", view === "favorites" ? rows : undefined)}
          >
            {testing ? <Square /> : <Activity />}
            {testing ? t("停止测试", "Stop test") : view === "favorites" ? t("测速收藏", "Test favorites") : t("测试延迟", "Test all")}
          </GlassButtonGroupItem>
        </GlassButtonGroup>
      </div>
      <div className="node-tools">
        <Choices label={t("节点视图", "Node view")} value={view} choices={nodeViews(t)}
          onChange={setView} />
        <div className="node-route-actions">
          <PathMap t={t} group={group.name} active={selected} options={options} live={client.status.phase==="running"}
            makeIndex={()=>androidPathIndex(client.status.groups)} latency={delays}
            select={!locked&&group.selectable?name=>run({action:"selectProxy",group:group.name,name}):undefined}/>
        <NodeComparison t={t} profileId={profile?.id??""} key={JSON.stringify([profile?.id,profile?.updatedAt,profile?.overrideRevision,client.status.startedAt])}
          group={group.name} eligible={eligible} selected={selected} favorites={favorites} delays={delays}
          unavailable={locked || !!progress} measure={(names,signal) => delay.compare(group.name,names,signal)}
          useNode={group.selectable ? name => run({action:"selectProxy",group:group.name,name}) : undefined}/>
        </div>
        {!testing && ((fastest && group.selectable) || failures.length > 0) && <div className="node-shortcuts">
          {fastest && group.selectable && <Button type="button" variant="ghost" size="sm"
            aria-label={t(`选择最快节点 ${fastest}`, `Choose fastest proxy ${fastest}`)}
            disabled={locked || !!progress || fastest === selected}
            onClick={() => void run({ action: "selectProxy", group: group.name, name: fastest })}>
            <Zap data-icon="inline-start" aria-hidden />
            <span className="truncate">{t("最快", "Fastest")} · {fastest}</span>
            <span>{delays.get(fastest)} ms</span>
          </Button>}
          {failures.length > 0 && <Button type="button" variant="ghost" size="sm"
            disabled={locked || !!progress} onClick={() => void delay.test(group.name, "", failures)}>
            <RotateCw data-icon="inline-start" aria-hidden />{t("重测失败", "Retry failed")}
          </Button>}
        </div>}
      </div>
      {!rows.length ? <p className="hint node-no-results" role="status">
        {view === "favorites" && !favoriteCount ? t("点节点旁的星标添加收藏。", "Tap a star to save a favorite.")
          : testing ? t("测速中…", "Testing…") : t("本组暂无失败的节点。", "No failed proxies in this group.")}
      </p> : <AnimatedList key={view}
        label={t("代理节点", "Proxy nodes")}
        className="nodes"
        itemClassName="node-row"
        viewportRef={list}
        items={rows}
        selected={selected}
        open={open}
        reduceMotion={reduceMotion}
        rowHeight={rowHeight}
        initialScrollTop={view === "source" ? (offsets.current.get(group.name) ?? 0) * rowHeight : 0}
        onScrollTopChange={top => { if (view === "source") offsets.current.set(group.name, top / rowHeight); }}
        renderItem={(name, active) => (
          <NodeActions
            group={group.name} name={name} active={active} protocol={group.types?.[name]}
            selectable={!locked && group.selectable !== false} canTest={!locked && !progress}
            ms={delays.get(name)} pending={testing && (progress.subset ? progress.subset.has(name) : !progress.name || progress.name === name)}
            favorite={favorites.has(name)} toggleFavorite={toggleFavorite} locked={locked} run={run} test={delay.test}
          />
        )}
      />}
    </div>
  );
}

// Keep stable rows out of React reconciliation when their neighbours enter
// the viewport or a batch of delay samples arrives.
const NodeActions = memo(function NodeActions({
  name, group, protocol, active, pending, selectable, canTest, ms, run, test, favorite, toggleFavorite, locked,
}: {
  name: string; group: string; protocol?: string; active: boolean; pending: boolean;
  selectable: boolean; canTest: boolean; ms?: number;
  run: ProxyClient["run"]; test: DelayTest["test"];
  favorite: boolean; toggleFavorite: (name: string) => void; locked: boolean;
}) {
  return (
    <>
      <GlassButtonGroupItem
        asChild aria-label={name} aria-pressed={active} disabled={!selectable}
        className="min-w-0! flex-1 justify-start! px-2! text-[length:var(--text-15)]! font-semibold aria-pressed:text-accent disabled:opacity-100!"
        onClick={() => {
          if (selectable && !active) void run({ action: "selectProxy", group, name });
        }}
      >
        <button>
          {active ? <CircleCheck className="fill-accent stroke-paper" aria-hidden /> : <Globe2 className="text-muted" aria-hidden />}
          <span className="grid min-w-0 text-left">
            <span className="truncate">{name}</span>
            {protocol && (
              <span className="truncate text-xs font-normal text-muted">
                {kindName(protocol)}
              </span>
            )}
          </span>
        </button>
      </GlassButtonGroupItem>
      <GlassButtonGroupItem aria-label={favorite ? t(`取消收藏 ${name}`, `Unfavorite ${name}`) : t(`收藏 ${name}`, `Favorite ${name}`)}
        aria-pressed={favorite} disabled={locked} className="node-favorite px-2!" onClick={() => toggleFavorite(name)}>
        <Star aria-hidden fill={favorite ? "currentColor" : "none"} />
      </GlassButtonGroupItem>
      {!nonEndpoints.has(name) && (
        <GlassButtonGroupItem
          aria-label={`${t("测试延迟", "Test latency")} ${name}`}
          disabled={!canTest}
          className="min-w-19! whitespace-nowrap px-1! text-sm! font-medium tabular-nums disabled:opacity-100!"
          onClick={() => void test(group, name)}
        >
          {ms === undefined
            ? pending ? "…" : <Activity className="text-muted" aria-hidden />
            : ms > 0 ? <span className="text-success">{ms} ms</span>
            : <span className="text-rose-700 dark:text-rose-300">{t("失败", "Failed")}</span>}
        </GlassButtonGroupItem>
      )}
    </>
  );
});
