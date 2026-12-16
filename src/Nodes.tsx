import { createContext, memo, useContext, useEffect, useMemo, useRef, type RefObject } from "react";
import {
  Accordion, AccordionHeader, AccordionItem, AccordionPanel, AccordionTrigger,
} from "@ui-sdk/react/accordion";
import {
  Activity, ChevronDown, CircleCheck, Globe2, Layers3, LocateFixed, Route, Shuffle, Square, Waypoints, Zap,
} from "lucide-react";
import AnimatedList from "@/components/AnimatedList";
import { useAppearance } from "@/theme/appearance";
import { PageTitle } from "@/PageTitle";
import { HeaderButton } from "@/Toolbar";
import {
  followGlass, GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator, GlassLayer,
} from "@/components/liquid-glass";
import { t } from "@/locale";
import type { DelayTest } from "@/delay";
import { request, type ProxyClient, type ProxyGroup } from "@/proxy";
import { GroupIcon } from "@/GroupIcon";
import { GroupPin, useGroupPins, type PinAction } from "@/GroupPin";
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

const loadIcon = (url: string) => request<{ data: string }>({ action: "groupIcon", url });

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
  const { pins, toggle } = useGroupPins(profile?.id);
  const actions = useMemo(() => ({ client, offsets, delay }), [client, offsets, delay]);
  // A subscription made of links or a provider alone can expose just the
  // implicit GLOBAL selector. It also controls MATCH,GLOBAL in rule mode.
  const visible = mode === "direct" ? [] : groups.filter(group =>
    mode === "global" || !group.implicit || groups.length === 1);
  const { progress } = delay;
  const testingExpanded = progress && expanded.includes(progress.group) && visible.some(group => group.name === progress.group);

  // Compact stats track the default exit only. Refresh automatic groups once
  // on entry and after an online test, never for each sample or manual pick.
  const { reload, locked } = client;
  const running = client.status.phase === "running";
  const testing = !!progress;
  const refreshGroups = useRef(true);
  useEffect(() => {
    if (!running || testing) {
      refreshGroups.current = running && testing;
      return;
    }
    if (locked || !refreshGroups.current) return;
    refreshGroups.current = false;
    // useProxy.reload discards results superseded by a command or newer read.
    void reload();
  }, [running, testing, locked, reload]);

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
            {pins.order(visible).map(group => (
              <GroupTile key={`${profile?.id}:${group.name}`} group={group} open={expanded.includes(group.name)}
                connected={running} pinned={pins.has(group.name)} onPin={toggle} />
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

const GroupTile = memo(function GroupTile({ group, open, connected, pinned, onPin }: PanelProps & {
  connected: boolean; pinned: boolean; onPin?: PinAction;
}) {
  const tile = useRef<HTMLDivElement>(null);
  const Icon = kinds[group.type]?.Icon ?? Layers3;
  const count = group.options.length;
  return (
    <AccordionItem value={group.name} ref={tile} data-glass-host="" className="proxy-group" data-pinned={pinned || undefined}
      onOpenChange={() => { if (tile.current) followGlass(tile.current); }}>
      {/* Keep the rim at its collapsed optical scale while the panel grows. */}
      <GlassLayer material="tinted" swell={false} restHeight={60} optics={tileOptics} slack={tileSlack} />
      <div className="group-heading">
        <AccordionHeader>
          <AccordionTrigger className="group-trigger">
            <GroupIcon source={group.icon} loader={loadIcon} connected={connected}
              className="group-icon grid size-9 shrink-0 place-items-center text-deep [&>img]:size-8 [&>img]:object-contain">
              <Icon size={22} strokeWidth={1.7} aria-hidden />
            </GroupIcon>
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span className="truncate" title={group.name}>{group.name}</span>
              <span className="truncate text-xs font-normal text-muted">
                {kindName(group.type || "Selector")} · {t(`${count} 个选项`, count === 1 ? "1 option" : `${count} options`)}
              </span>
              {group.selected && <span className="group-current" title={group.selected}>
                <CircleCheck size={13} aria-hidden />
                <span className="sr-only">{t("已选节点", "Selected proxy")} </span>
                <span className="truncate">{group.selected}</span>
              </span>}
            </span>
            <ChevronDown size={18} aria-hidden />
          </AccordionTrigger>
        </AccordionHeader>
        <GroupPin name={group.name} pinned={pinned} onPin={onPin} t={t} />
      </div>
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

  function locate() {
    const node = list.current;
    const index = options.indexOf(selected);
    if (!node || index < 0) return;
    node.scrollTop = (index + .5) * rowHeight - node.clientHeight / 2;
  }

  if (!options.length) return <p className="hint pb-3">{t("启动代理后加载节点。", "Connect to load proxies.")}</p>;

  return (
    <div className="node-browser">
      <div className="node-heading">
        <span className="node-progress" role="status">
          {!testing ? t("统一延迟", "Latency") : progress.total ? (
            <><span>{t("已测", "Tested")} </span>{progress.completed} / {progress.total}</>
          ) : t("正在准备…", "Preparing…")}
        </span>
        <GlassButtonGroup aria-label={t("代理节点", "Proxy nodes")} material="tinted" className="bg-glacier text-download">
          {selected && (
            <GlassButtonGroupItem
              aria-label={`${t("定位当前节点", "Locate selected proxy")} ${selected}`}
              className="px-2! text-accent"
              onClick={locate}
            >
              <LocateFixed />
            </GlassButtonGroupItem>
          )}
          {selected && <GlassButtonGroupSeparator />}
          <GlassButtonGroupItem
            className="px-2.5! disabled:opacity-100! aria-disabled:opacity-100!"
            disabled={progress ? !testing : locked}
            onClick={() => testing ? delay.stop() : void delay.test(group.name)}
          >
            {testing ? <Square /> : <Activity />}
            {testing ? t("停止测试", "Stop test") : t("测试延迟", "Test all")}
          </GlassButtonGroupItem>
        </GlassButtonGroup>
      </div>
      <AnimatedList
        label={t("代理节点", "Proxy nodes")}
        className="nodes"
        itemClassName="node-row"
        viewportRef={list}
        items={options}
        selected={selected}
        open={open}
        reduceMotion={reduceMotion}
        rowHeight={rowHeight}
        initialScrollTop={(offsets.current.get(group.name) ?? 0) * rowHeight}
        onScrollTopChange={top => offsets.current.set(group.name, top / rowHeight)}
        renderItem={(name, active) => (
          <NodeActions
            group={group.name} name={name} active={active} protocol={group.types?.[name]}
            selectable={!locked && group.selectable !== false} canTest={!locked && !progress}
            ms={delays.get(name)} pending={testing && (!progress.name || progress.name === name)}
            run={run} test={delay.test}
          />
        )}
      />
    </div>
  );
}

// Keep stable rows out of React reconciliation when their neighbours enter
// the viewport or a batch of delay samples arrives.
const NodeActions = memo(function NodeActions({
  name, group, protocol, active, pending, selectable, canTest, ms, run, test,
}: {
  name: string; group: string; protocol?: string; active: boolean; pending: boolean;
  selectable: boolean; canTest: boolean; ms?: number;
  run: ProxyClient["run"]; test: DelayTest["test"];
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
