import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Activity, AppWindow, ArrowUpToLine, Globe2, Pause, Play, Search, Trash2, Unplug } from "lucide-react";
import { DetailHeader } from "@/Detail";
import { android, type RequestKind } from "@/proxy";
import { useRequestLog, type RequestEntry } from "@/requestLog";
import { GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator, GlassTabs } from "@/components/liquid-glass";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import {
  GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle,
} from "@/components/liquid-glass/glass-dialog";
import "./requests.css";

const labels = { normal: "普通请求", dns: "DNS 请求" };
const states: Record<string, string> = { active: "已连接", closed: "已结束", failed: "连接失败", rejected: "已拒绝" };
const clock = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
const date = new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit" });
const noRows: RequestEntry[] = [];

// Mihomo's REJECT outbounds return a dummy connection which can close normally.
function state(item: RequestEntry) {
  const exit = item.chains?.[item.chains.length - 1];
  if (item.status !== "failed" && (exit === "REJECT" || exit === "REJECT-DROP")) return "rejected";
  return item.status;
}

function duration(ms: number) {
  return ms === 0 ? "< 1 ms" : ms + " ms";
}

function bytes(value: number) {
  if (value < 1024) return value + " B";
  const unit = Math.min(3, Math.floor(Math.log(value) / Math.log(1024)));
  return (value / 1024 ** unit).toFixed(1) + " " + ["B", "KB", "MB", "GB"][unit];
}

function matches(row: RequestEntry, text: string) {
  return [row.app?.name, row.app?.packageName, row.host, row.network, row.source, row.destination, row.rule, row.status, states[state(row)],
    row.queryType, ...(row.chains ?? []), ...(row.answers ?? [])]
    .some(value => value?.toLowerCase().includes(text));
}

function AppIcon({ item }: { item: RequestEntry }) {
  const icon = item.app?.icon;
  const Fallback = item.queryType ? Globe2 : AppWindow;
  return (
    <span className="request-icon" aria-hidden data-glass-skip="">
      {icon?.startsWith("data:image/png;base64,")
        ? <img src={icon} alt="" decoding="async" width={34} height={34} />
        : <Fallback size={20} strokeWidth={1.7} />}
    </span>
  );
}

function Details({ item, dns }: { item: RequestEntry; dns: boolean }) {
  const time = date.format(item.time) + " " + clock.format(item.time) + "." + String(item.time % 1000).padStart(3, "0");
  return (
    <>
      <GlassDialogTitle>{dns ? "DNS 详情" : "请求详情"}</GlassDialogTitle>
      <div className="request-details">
        <GlassDialogDescription className="mt-0!">{item.host || item.destination}</GlassDialogDescription>
        <div className="request-app">
          <AppIcon item={item} />
          <div>
            <strong>{item.app?.name ?? "未识别来源"}</strong>
            {item.app && <div className="text-xs text-muted">{item.app.packageName}</div>}
          </div>
        </div>
        <dl>
          <dt>时间</dt><dd>{time}</dd>
          {dns ? (
            <>
              <dt>查询类型</dt><dd>{item.queryType}</dd>
              <dt>返回码</dt><dd>{item.status}</dd>
              <dt>解析结果</dt><dd>{item.answers?.join("\n") || "无记录"}</dd>
            </>
          ) : (
            <>
              <dt>状态</dt><dd>{states[state(item)] ?? item.status}</dd>
              <dt>协议</dt><dd>{item.network}</dd>
              {item.source && <><dt>来源</dt><dd>{item.source}</dd></>}
              {item.destination && <><dt>目标</dt><dd>{item.destination}</dd></>}
              {item.rule && <><dt>匹配规则</dt><dd>{item.rule}</dd></>}
              {item.chains?.length ? <><dt>代理链</dt><dd>{item.chains.join(" → ")}</dd></> : null}
              {item.status !== "failed" && <>
                <dt>上传</dt><dd>{bytes(item.upload ?? 0)}</dd>
                <dt>下载</dt><dd>{bytes(item.download ?? 0)}</dd>
              </>}
            </>
          )}
          {item.duration != null && (item.status !== "active" || item.duration > 0) &&
            <><dt>{dns ? "解析耗时" : "持续时间"}</dt><dd>{duration(item.duration)}</dd></>}
        </dl>
      </div>
      <GlassDialogFooter>
        <GlassDialogClose variant="solid" className="bg-graphite!">关闭</GlassDialogClose>
      </GlassDialogFooter>
    </>
  );
}

function Row({ item, dns, open }: { item: RequestEntry; dns: boolean; open: (item: RequestEntry) => void }) {
  const result = state(item);
  const failed = dns ? result !== "NOERROR" : result === "failed" || result === "rejected";
  const port = !dns && item.host && item.destination?.match(/:\d+$/)?.[0];
  const info = dns
    ? failed ? item.status : item.answers?.join(", ") || "无记录"
    : item.chains?.join(" → ") || item.rule || item.destination;
  const status = dns
    ? item.duration == null ? item.status : duration(item.duration)
    : states[result] ?? result;
  return (
    <button type="button" className="request-row" onClick={() => open(item)}
      style={{ height: rowHeight }} data-state={failed ? "failed" : item.status}>
      <AppIcon item={item} />
      <span className="request-host truncate">{item.host || item.destination}
        {port && <span className="text-muted font-normal">{port}</span>}
      </span>
      <time>{clock.format(item.time)}</time>
      <span className="request-origin">
        <span className="truncate">{item.app?.name ?? "未识别来源"}</span>
        <span className="request-protocol">{dns ? item.queryType : item.network}</span>
      </span>
      <span className="request-state">{status}</span>
      <span className="request-info truncate">{info}</span>
    </button>
  );
}

// Keep the toolbar still and limit updates to one viewport plus a few rows.
const rowHeight = 80;
function LogList({ rows, dns, open, hold }: {
  rows: RequestEntry[];
  dns: boolean;
  open: (item: RequestEntry) => void;
  hold: (value: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [start, setStart] = useState(0);
  const [size, setSize] = useState(14);
  useLayoutEffect(() => {
    const list = ref.current!;
    const observer = new ResizeObserver(() => setSize(Math.ceil(list.clientHeight / rowHeight) + 9));
    observer.observe(list);
    return () => observer.disconnect();
  }, []);
  const end = Math.min(rows.length, start + size);
  return (
    <div ref={ref} className="request-list" aria-label="请求记录" role="region"
      onScroll={event => {
        const top = event.currentTarget.scrollTop;
        hold(top > 1);
        setStart(Math.max(0, Math.floor(top / rowHeight) - 4));
      }}>
      <div style={{ paddingTop: start * rowHeight, paddingBottom: (rows.length - end) * rowHeight }}>
        {rows.slice(start, end).map(item => <Row key={item.id} item={item} dns={dns} open={open} />)}
      </div>
    </div>
  );
}

export function Requests({ back }: { back: () => void }) {
  const [kind, setKind] = useState<RequestKind>("normal");
  const [query, setQuery] = useState("");
  const [paused, setPaused] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const [position, setPosition] = useState(0);
  const [detail, setDetail] = useState<RequestEntry>();
  const [confirm, setConfirm] = useState(false);
  const [clearFailed, setClearFailed] = useState(false);
  const { snapshot, problem, clearing, clear, reload } = useRequestLog(kind, paused || browsing || confirm);
  const dns = kind === "dns";
  const ready = snapshot?.kind === kind;
  const items = ready ? snapshot.items : noRows;
  // Pin the last observed counters if the open row rolls out of the bounded log.
  useLayoutEffect(() => {
    if (!snapshot?.running) {
      setDetail(undefined);
      setConfirm(false);
    } else if (detail) {
      const current = items.find(item => item.id === detail.id);
      if (current && current !== detail) setDetail(current);
    }
  }, [snapshot?.running, items, detail]);
  const search = query.trim().toLowerCase();
  const rows = useMemo(() => search ? items.filter(row => matches(row, search)) : items, [items, search]);
  const dismiss = useCallback(() => {
    setConfirm(false);
    setDetail(undefined);
  }, []);

  function top() {
    setPosition(n => n + 1);
    setBrowsing(false);
  }
  function follow() {
    setPaused(false);
    top();
  }
  async function clearSelected() {
    setConfirm(false);
    if (await clear()) {
      top();
      setClearFailed(false);
    } else {
      setClearFailed(true);
    }
  }

  const message = !android ? "请在安卓应用中查看请求"
    : !ready ? problem ? "暂时无法读取请求" : "正在读取请求…"
    : !snapshot.running ? "代理未启动"
    : search ? "没有匹配的请求"
    : paused ? "刷新已暂停" : dns ? "等待 DNS 查询" : "等待新连接";
  const EmptyIcon = search ? Search : !snapshot?.running ? Unplug : dns ? Globe2 : Activity;
  const action = paused ? "继续刷新" : "暂停刷新";

  return (
    <section className="page requests" data-stagger="">
      <DetailHeader title="请求" back={detail || confirm ? dismiss : back}>
        <GlassButtonGroup aria-label="记录操作" material="tinted" className="ml-auto bg-ice text-accent">
          <GlassButtonGroupItem aria-label={action} disabled={!snapshot?.running || clearing}
            onClick={() => paused ? follow() : setPaused(true)}>
            {paused ? <Play /> : <Pause />}
          </GlassButtonGroupItem>
          <GlassButtonGroupSeparator />
          <GlassButtonGroupItem aria-label="清空记录" disabled={!items.length || clearing} onClick={() => setConfirm(true)}>
            <Trash2 />
          </GlassButtonGroupItem>
        </GlassButtonGroup>
      </DetailHeader>
      <GlassTabs<RequestKind> aria-label="请求类型" size="lg" value={kind}
        options={[
          { value: "normal", label: labels.normal, icon: <Activity aria-hidden /> },
          { value: "dns", label: labels.dns, icon: <Globe2 aria-hidden /> },
        ]}
        onValueChange={next => {
          if (next === kind || clearing) return;
          setKind(next);
          setClearFailed(false);
          setQuery("");
          follow();
        }}
        highlightClassName="bg-paper shadow-sm"
        className="w-full bg-glacier! [&_[role=radio]]:flex-1 [&_[role=radio]]:px-1! [&_[aria-checked=true]]:text-accent! [&_[aria-checked=false]]:text-muted!" />
      <GlassInput aria-label="搜索请求" material="tinted" className="w-full bg-ice text-ink"
        autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="search"
        start={<Search />} clearLabel="清空搜索" value={query}
        placeholder={dns ? "搜索应用、域名、IP 或查询类型" : "搜索应用、域名、IP、规则或节点"}
        onValueChange={text => { setQuery(text); top(); }}
        onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} />
      <div className="request-feed">
        <div className="request-summary">
          {clearFailed ? <span role="alert">清空失败，请重试</span>
            : problem ? <button onClick={() => { follow(); reload(); }}>{problem}，重试</button>
            : <span>{!ready && android ? "正在读取" : !snapshot?.running ? "未连接" : paused ? "已暂停刷新" : browsing ? "查看历史" : "实时更新"}</span>}
          {browsing ? <button type="button" onClick={follow}><ArrowUpToLine size={15} />回到最新</button>
            : <span>{search ? rows.length + " / " : ""}{items.length} 条</span>}
        </div>
        {rows.length ? (
          <LogList key={position} rows={rows} dns={dns} open={setDetail} hold={setBrowsing} />
        ) : (
          <div className="empty-state request-empty">
            <EmptyIcon aria-hidden size={40} strokeWidth={1.4} />
            <div className="grid gap-1">
              <h2>{message}</h2>
              {ready && !snapshot.running && <p className="hint">在主页启动代理后，经过内核的请求会显示在这里。</p>}
            </div>
          </div>
        )}
      </div>
      <GlassDialog open={!!detail} onOpenChange={show => { if (!show) setDetail(undefined); }}>
        <GlassDialogContent>{detail && <Details item={detail} dns={dns} />}</GlassDialogContent>
      </GlassDialog>
      <GlassDialog alert open={confirm} onOpenChange={setConfirm}>
        <GlassDialogContent>
          <GlassDialogTitle>清空{labels[kind]}记录？</GlassDialogTitle>
          <GlassDialogDescription>将删除这一类的全部记录，现有连接不受影响。</GlassDialogDescription>
          <GlassDialogFooter>
            <GlassDialogClose>取消</GlassDialogClose>
            <GlassDialogClose variant="solid" className="bg-graphite!" onClick={() => void clearSelected()}>清空</GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </section>
  );
}
