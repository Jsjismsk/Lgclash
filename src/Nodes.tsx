import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import {
  Activity, Check, Globe2, Layers3, LocateFixed, Route, Shuffle, Square, Waypoints, Zap,
} from "lucide-react";
import { GlassButton, GlassButtonGroup, GlassButtonGroupItem } from "@/components/liquid-glass";
import {
  GlassAccordion, GlassAccordionContent, GlassAccordionItem, GlassAccordionTrigger,
} from "@/components/liquid-glass/glass-accordion";
import type { DelayTest } from "@/delay";
import type { ProxyClient, ProxyGroup } from "@/proxy";

const kinds: Record<string, { label: string; Icon: typeof Globe2 }> = {
  Selector: { label: "手动选择", Icon: Waypoints },
  URLTest: { label: "自动选择", Icon: Zap },
  Fallback: { label: "故障转移", Icon: Route },
  LoadBalance: { label: "负载均衡", Icon: Shuffle },
};

function GroupIcon({ group }: { group: ProxyGroup }) {
  const [failed, setFailed] = useState("");
  const Icon = kinds[group.type]?.Icon ?? Layers3;
  return (
    <span className="grid size-9 shrink-0 place-items-center text-accent" data-glass-skip="">
      {group.icon?.startsWith("https://") && group.icon !== failed ? (
        <img
          src={group.icon} alt="" width="32" height="32" loading="lazy"
          className="size-8 object-contain" decoding="async" referrerPolicy="no-referrer"
          onError={() => setFailed(group.icon!)}
        />
      ) : <Icon size={24} strokeWidth={1.65} aria-hidden />}
    </span>
  );
}

type GroupProps = {
  client: ProxyClient;
  offsets: RefObject<Map<string, number>>;
  delay: DelayTest;
};

export function Proxies({ client, expanded, onExpand, offsets, delay }: GroupProps & {
  expanded: string[];
  onExpand: (names: string[]) => void;
}) {
  const { groups, mode, profile } = client.status;
  // GLOBAL is a synthetic selector unless it was declared in the YAML.
  const visible = groups.filter((item) => !item.implicit || mode === "global" || groups.length === 1);
  const { progress } = delay;

  return (
    <section className="page proxy">
      <header className="flex min-h-10 items-center justify-between gap-3">
        <h1>代理</h1>
        {progress && !expanded.includes(progress.group) ? (
          <GlassButton
            material="tinted" icon={<Square />} iconPosition="start"
            className="bg-graphite text-white" onClick={delay.stop}
          >
            停止测试
          </GlassButton>
        ) : <span className="min-w-0 truncate text-sm text-muted">{profile?.name}</span>}
      </header>
      {delay.error && <p className="text-sm text-rose-700" role="alert">{delay.error}</p>}
      {visible.length === 0 ? <p className="hint">当前配置没有可用的策略组。</p> : (
        <GlassAccordion
          variant="tiles" bounce={false} multiple
          value={expanded} onValueChange={onExpand}
        >
          {visible.map((group) => (
            <GlassAccordionItem className="min-w-0 px-3! text-ink" key={group.name} value={group.name}>
              <GlassAccordionTrigger
                aria-label={group.name}
                className="min-w-0 items-center! gap-3! py-4! hover:no-underline!"
              >
                <GroupIcon group={group} />
                <span className="grid min-w-0 flex-1 gap-1">
                  <span className="truncate">{group.name}</span>
                  <span className="truncate text-xs font-normal text-muted">
                    {kinds[group.type]?.label ?? group.type ?? "手动选择"}
                    {group.selected && ` · ${group.selected}`}
                  </span>
                </span>
                <span className="count">{group.options.length}</span>
              </GlassAccordionTrigger>
              <GlassAccordionContent className="text-ink">
                <Nodes group={group} client={client} offsets={offsets} delay={delay} />
              </GlassAccordionContent>
            </GlassAccordionItem>
          ))}
        </GlassAccordion>
      )}
    </section>
  );
}

const rowHeight = 56;
const overscan = 5;
const nonEndpoints = new Set(["COMPATIBLE", "REJECT", "REJECT-DROP", "PASS", "PASS-RULE", "DNS", "REMATCH"]);

function Nodes({ group, client, offsets, delay }: GroupProps & { group: ProxyGroup }) {
  const { locked, run } = client;
  const list = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [rows, setRows] = useState(0);
  const { options, selected } = group;
  const { progress, delays } = delay;
  const first = Math.max(0, Math.min(top, options.length - rows) - overscan);
  const end = Math.min(options.length, first + rows + 2 * overscan);
  const hasNodes = options.length > 0;

  useLayoutEffect(() => {
    const node = list.current;
    if (!node) return;
    const saved = offsets.current;
    node.scrollTop = saved.get(group.name) ?? 0;
    const measure = () => {
      setRows(Math.ceil(node.clientHeight / rowHeight) + 1);
      setTop(Math.floor(node.scrollTop / rowHeight));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => {
      saved.set(group.name, node.scrollTop);
      observer.disconnect();
    };
  }, [group.name, hasNodes, offsets]);

  function locate() {
    const node = list.current;
    const index = options.indexOf(selected);
    if (!node || index < 0) return;
    node.scrollTop = (index + .5) * rowHeight - node.clientHeight / 2;
    setTop(Math.floor(node.scrollTop / rowHeight));
  }

  if (!hasNodes) return <p className="hint">启动代理后加载节点。</p>;

  return (
    <div className="node-browser">
      <div className="node-heading">
        <span className="hint mr-auto tabular-nums" role="status">
          {progress?.group !== group.name ? "统一延迟"
            : progress.total ? `已测 ${progress.completed} / ${progress.total}` : "正在准备…"}
        </span>
        {selected && (
          <GlassButton
            aria-label={`定位当前节点 ${selected}`}
            className="w-10 bg-ice px-0! text-accent"
            material="tinted"
            icon={<LocateFixed />}
            onClick={locate}
          />
        )}
        <GlassButton
          material="tinted"
          className="bg-glacier px-3! text-accent"
          icon={progress?.group === group.name ? <Square /> : <Activity />}
          iconPosition="start"
          disabled={progress ? progress.group !== group.name : locked}
          onClick={() => progress ? delay.stop() : void delay.test(group.name)}
        >
          {progress?.group === group.name ? "停止测试" : "测试延迟"}
        </GlassButton>
      </div>
      {/* Keep one stationary glass surface. Only the rows inside it scroll. */}
      <div className="node-window" style={{ height: Math.min(options.length, 9) * rowHeight + 8 }}>
        <GlassButtonGroup
          aria-label="代理节点"
          orientation="vertical"
          size="lg"
          material="tinted"
          className="min-h-0 w-full bg-ice text-ink"
        >
          <div
            ref={list}
            className="nodes"
            onScroll={(event) => setTop(Math.floor(event.currentTarget.scrollTop / rowHeight))}
          >
            <div style={{ paddingTop: first * rowHeight, paddingBottom: (options.length - end) * rowHeight }}>
              {options.slice(first, end).map((name) => {
                const ms = delays.get(name);
                const active = selected === name;
                const protocol = group.types?.[name];
                const pending = progress?.group === group.name && (!progress.name || progress.name === name);
                return (
                  <div key={name} className="node-row" style={{ height: rowHeight }}>
                    <GlassButtonGroupItem
                      aria-label={name}
                      aria-pressed={active}
                      disabled={locked || group.selectable === false}
                      className="min-w-0! flex-1 justify-start! px-2! aria-pressed:text-accent disabled:opacity-100! aria-disabled:opacity-100!"
                      onClick={() => {
                        if (group.selectable !== false && !active) void run({ action: "selectProxy", group: group.name, name });
                      }}
                    >
                      {active ? <Check aria-hidden /> : <Globe2 className="text-muted" aria-hidden />}
                      <span className="grid min-w-0 text-left">
                        <span className="truncate">{name}</span>
                        {protocol && (
                          <span className="truncate text-xs font-normal text-muted">
                            {kinds[protocol]?.label ?? protocol}
                          </span>
                        )}
                      </span>
                    </GlassButtonGroupItem>
                    {!nonEndpoints.has(name) && (
                      <GlassButtonGroupItem
                        aria-label={`测试延迟 ${name}`}
                        disabled={locked || !!progress}
                        className="w-19 px-1! text-sm! font-medium tabular-nums disabled:opacity-100! aria-disabled:opacity-100!"
                        onClick={() => void delay.test(group.name, name)}
                      >
                        {ms === undefined
                          ? pending ? "…" : <Activity className="text-muted" aria-hidden />
                          : ms > 0 ? <span className="text-success">{ms} ms</span>
                          : <span className="text-rose-700">失败</span>}
                      </GlassButtonGroupItem>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </GlassButtonGroup>
      </div>
    </div>
  );
}
