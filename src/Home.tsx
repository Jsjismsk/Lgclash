import { ArrowDown, ArrowUp, ChartNoAxesCombined, FilePlus2, Power } from "lucide-react";
import { useEffect, useState } from "react";
import { GlassButton, GlassCard } from "@/components/liquid-glass";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
  GlassDialogTrigger,
} from "@/components/liquid-glass/glass-dialog";
import { modes, useTraffic, type ProxyClient, type Status } from "@/proxy";

const phases = {
  stopped: "未连接",
  starting: "连接中",
  running: "已连接",
  stopping: "断开中",
  error: "连接失败",
};

function Elapsed({ start }: { start?: number }) {
  const [time, setTime] = useState(Date.now);
  useEffect(() => {
    if (!start) return;
    let timer: number;
    const resume = () => {
      clearInterval(timer);
      if (document.hidden) return;
      setTime(Date.now());
      timer = window.setInterval(() => setTime(Date.now()), 1000);
    };
    resume();
    document.addEventListener("visibilitychange", resume);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [start]);
  const seconds = start ? Math.max(0, Math.floor((time - start) / 1000)) : 0;
  const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return (
    <div className="timer font-light tabular-nums" aria-label="连接时长">
      {parts.map((part) => String(part).padStart(2, "0")).join(":")}
    </div>
  );
}

function quantity(bytes: number) {
  if (bytes > 0 && bytes < 1024) return [String(Math.ceil(bytes)), "B"];
  const i = bytes < 1024 ? 0 : Math.min(3, Math.floor(Math.log(bytes) / Math.log(1024)) - 1);
  const amount = bytes / 1024 ** (i + 1);
  return [amount.toFixed(amount >= 100 || !bytes ? 0 : 1), ["KB", "MB", "GB", "TB"][i]];
}

function Transfer({ up = false, rate, total }: { up?: boolean; rate: number; total: number }) {
  const [value, unit] = quantity(rate);
  return (
    <div className="flex flex-col items-center gap-1 tabular-nums">
      <div className="flex items-center gap-1.5 text-sm font-medium">
        {up ? (
          <ArrowUp size={17} className="text-orange-600" />
        ) : (
          <ArrowDown size={17} className="text-accent" />
        )}
        {up ? "上传" : "下载"}
      </div>
      <div className="flex items-baseline gap-1.5">
        <span className="text-[1.75rem] leading-10 font-medium tracking-tight">{value}</span>
        <span className="text-xs text-muted">{unit}/s</span>
      </div>
      <span className="text-xs text-muted">累计 {quantity(total).join(" ")}</span>
    </div>
  );
}

function TrafficCard({
  status,
  interval,
  reload,
}: {
  status: Status;
  interval: number;
  reload: () => Promise<void>;
}) {
  const sample = useTraffic(status, interval, reload);
  return (
    <GlassCard
      material="tinted"
      className="grid w-full grid-cols-[1fr_auto_1fr] items-center overflow-hidden bg-mist py-5"
    >
      <Transfer rate={sample.down} total={sample.downTotal} />
      <span aria-hidden className="h-13 w-px bg-slate-300" />
      <Transfer up rate={sample.up} total={sample.upTotal} />
    </GlassCard>
  );
}

function ConnectionDetails({ status }: { status: Status }) {
  const mode = modes.find((m) => m.value === status.mode)?.label;
  return (
    <GlassDialog>
      <GlassDialogTrigger
        aria-label="连接详情"
        material="tinted"
        className="w-10 bg-mist px-0! text-accent"
        icon={<ChartNoAxesCombined />}
      />
      <GlassDialogContent>
        <GlassDialogTitle>连接详情</GlassDialogTitle>
        <GlassDialogDescription>
          {phases[status.phase]} · {mode}模式
        </GlassDialogDescription>
        <dl className="my-4 grid grid-cols-[auto_1fr] gap-x-5 gap-y-3 text-sm">
          <dt>当前配置</dt>
          <dd className="text-right wrap-anywhere">{status.profile?.name ?? "尚未导入"}</dd>
          <dt>内核</dt>
          <dd className="text-right">Mihomo</dd>
          <dt>网络接口</dt>
          <dd className="text-right">Android VPN · IPv4</dd>
        </dl>
        <GlassDialogFooter>
          <GlassDialogClose variant="solid">关闭</GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}

export function Home({
  client,
  openProfile,
  interval,
  traffic,
  visible,
}: {
  client: ProxyClient;
  openProfile: () => void;
  interval: number;
  traffic: boolean;
  visible: boolean;
}) {
  const { status, busy, locked, run, reload } = client;
  const active = status.phase === "running";
  const label = busy === "start" ? "等待授权" : busy === "stop" ? "断开中" : phases[status.phase];
  return (
    <section className="home flex h-full flex-col">
      <header className="flex items-center justify-between">
        <h1 className="flex items-center gap-2.5 text-[21px] font-semibold tracking-tight">
          <svg
            width="32"
            height="32"
            viewBox="0 0 36 36"
            fill="currentColor"
            className="text-accent"
            aria-hidden
          >
            <path d="M17 2C14 7 4 17 4 23a14 14 0 0 0 1 5L20 8l-3-6Z" />
            <path
              d="M22 10 7 30c3 3 6 4 11 4C31 34 36 22 22 10Zm-1 10c4 5 3 10-6 9l6-9Z"
              fillRule="evenodd"
            />
          </svg>
          Liquid Glass
        </h1>
        <ConnectionDetails status={status} />
      </header>
      <div className="flex flex-1 flex-col items-center justify-center py-7">
        <div
          className="flex items-center gap-2 text-[15px] font-medium tracking-widest text-muted"
          role="status"
        >
          <span className={`size-2 rounded-full ${active ? "bg-emerald-500" : "bg-slate-400"}`} />
          {label}
        </div>
        <Elapsed start={active && visible ? status.startedAt : undefined} />
        <GlassButton
          material="tinted"
          size="lg"
          className="min-w-40 bg-accent text-white"
          disabled={locked}
          iconPosition="start"
          icon={status.profile ? <Power /> : <FilePlus2 />}
          onClick={() =>
            status.profile ? void run({ action: active ? "stop" : "start" }) : openProfile()
          }
        >
          {!status.profile ? "导入配置" : active ? "断开代理" : "启动代理"}
        </GlassButton>
        {status.profile && (
          <p className="mt-4 max-w-full truncate text-sm font-medium text-muted">
            {status.profile.name} · {modes.find((m) => m.value === status.mode)?.label}模式
          </p>
        )}
      </div>
      <div className="mt-auto">
        {traffic && (
          <TrafficCard status={status} interval={visible ? interval : 0} reload={reload} />
        )}
      </div>
    </section>
  );
}
