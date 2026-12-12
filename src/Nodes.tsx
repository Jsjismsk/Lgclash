import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Activity, Check, Globe2, LocateFixed, Square } from "lucide-react";
import { GlassButton, GlassButtonGroup, GlassButtonGroupItem } from "@/components/liquid-glass";
import type { DelayTest } from "@/delay";
import type { ProxyClient, Status } from "@/proxy";

const rowHeight = 52;
const overscan = 5;
const nonEndpoints = new Set(["COMPATIBLE", "REJECT", "REJECT-DROP", "PASS", "PASS-RULE", "DNS", "REMATCH"]);

export function Nodes({ group, locked, run, offsets, delay }: {
  group: Status["groups"][number];
  locked: boolean;
  run: ProxyClient["run"];
  offsets: RefObject<Map<string, number>>;
  delay: DelayTest;
}) {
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
        <div className="min-w-0 flex-1">
          <h2>代理节点 <span className="count">{options.length}</span></h2>
          <p className="hint tabular-nums" role="status">
            {progress
              ? progress.total ? `已测 ${progress.completed} / ${progress.total}` : "正在准备…"
              : "统一延迟"}
          </p>
        </div>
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
          className="bg-graphite px-4! text-white"
          icon={progress ? <Square /> : <Activity />}
          iconPosition="start"
          disabled={!progress && locked}
          onClick={() => progress ? delay.stop() : void delay.test()}
        >
          {progress ? "停止测试" : "测试延迟"}
        </GlassButton>
      </div>
      {delay.error && <p className="text-sm text-rose-700" role="alert">{delay.error}</p>}

      {/* Keep one stationary glass surface. Only the rows inside it scroll. */}
      <div className="node-window" style={{ maxHeight: options.length * rowHeight + 8 }}>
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
                const pending = progress && (!progress.name || progress.name === name);
                return (
                  <div key={name} className="node-row" style={{ height: rowHeight }}>
                    <GlassButtonGroupItem
                      aria-label={name}
                      aria-pressed={active}
                      disabled={locked}
                      className="min-w-0! flex-1 justify-start! px-3! aria-pressed:text-accent"
                      onClick={() => void run({ action: "selectProxy", group: group.name, name })}
                    >
                      {active ? <Check aria-hidden /> : <Globe2 className="text-muted" aria-hidden />}
                      <span className="truncate">{name}</span>
                    </GlassButtonGroupItem>
                    {!nonEndpoints.has(name) && (
                      <GlassButtonGroupItem
                        aria-label={`测试延迟 ${name}`}
                        disabled={locked || !!progress}
                        className="w-22 px-2! text-sm! font-medium tabular-nums disabled:opacity-100! aria-disabled:opacity-100!"
                        onClick={() => void delay.test(name)}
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
