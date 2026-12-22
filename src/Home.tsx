import { t } from "@/locale";
import {
  ArrowDownLeft, ArrowUpRight, ChartNoAxesCombined,
  CloudDownload, LoaderCircle, Shield, ShieldCheck, Timer, Waypoints,
} from "@/icons";
import { MetallicPaint } from "@/components/MetallicPaint";
import { useEffect, useState } from "react";
import { OrbControl, type OrbActions } from "./routing/OrbControl";
import {openCommands} from "./experience/CommandPalette";
import { useAppearance } from "@/theme/appearance";
import { Orb } from "@/theme/Orb";
import { HeaderButton } from "@/Toolbar";
import { AdaptiveTabs } from "./theme/AdaptiveTabs";
import { ConnectionSlide } from "./theme/ConnectionSlide";
import { GlassButton, GlassCard, GlassCounter } from "@/components/liquid-glass";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
  GlassDialogTrigger,
} from "@/components/liquid-glass/glass-dialog";
import { SessionLimits, type LimitState } from "./SessionLimits";
import { TrafficTimeline } from "./TrafficTimeline";
import { modes, readWindow, request, trafficLabel, useTraffic, type ProxyClient, type Status } from "@/proxy";

const sessionLimits = (query: object) => request<LimitState>({ action:"sessionLimits",query });

const phases = {
  get stopped() { return t("未连接", "Disconnected"); },
  get starting() { return t("连接中", "Connecting"); },
  get running() { return t("已连接", "Connected"); },
  get stopping() { return t("断开中", "Disconnecting"); },
  get error() { return t("连接失败", "Connection failed"); },
};

const clockFormat = { minimumIntegerDigits: 2, useGrouping: false } as const;
const clockNumber = new Intl.NumberFormat(undefined, clockFormat);

const marks = Array.from({ length: 60 }, (_, i) => (
  <path
    key={i}
    d={i % 5 === 0 ? "M0 -119v8" : "M0 -119v4"}
    transform={`rotate(${i * 6})`}
    strokeWidth={i % 5 === 0 ? 1.5 : 1}
  />
));

function Elapsed({ start, phase, live, orb }: { start?: number; phase: string; live: boolean; orb: import("react").ReactNode }) {
  const { graphics, reduceMotion } = useAppearance();
  const [time, setTime] = useState(Date.now);
  useEffect(() => {
    if (!start || !live) return;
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
  }, [start, live]);
  const seconds = start ? Math.max(0, Math.floor((time - start) / 1000)) : 0;
  const Icon = start ? ShieldCheck : Shield;
  const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  // No need to build six reels of hidden digits for a stationary clock.
  const rolling = !!start && graphics !== "static" && !reduceMotion && document.documentElement.dataset.pace !== "still";
  return (
    <div className="instrument" data-stagger="">
      <div className="relay">
        <svg viewBox="-120 -120 240 240" stroke="currentColor" aria-hidden>
          {marks}
          {start && <path d="M0 -120v10" strokeWidth="3" className="second" transform={`rotate(${seconds * 6})`} />}
        </svg>
        {orb}
      </div>
      <div className="phase" role="status">
        <Icon size={17} strokeWidth={1.9} aria-hidden />
        {phase}
      </div>
      <div className="timer" role="timer" aria-label={t("连接时长", "Connection duration")}>
        {rolling ? <>
          <GlassCounter value={parts[0]} format={clockFormat} />
          <span>:</span>
          <GlassCounter value={parts[1]} format={clockFormat} />
          <span>:</span>
          <GlassCounter value={parts[2]} format={clockFormat} />
        </> : <span>{parts.map(n => clockNumber.format(n)).join(":")}</span>}
      </div>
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
  const Icon = up ? ArrowUpRight : ArrowDownLeft;
  return (
    <div className="transfer">
      <div className="direction">
        <Icon size={18} aria-hidden />
        {up ? t("上传", "Upload") : t("下载", "Download")}
      </div>
      <div className="speed"><strong>{value}</strong> {unit}/s</div>
      <span className="total">{t("累计", "Total")} {quantity(total).join(" ")}</span>
    </div>
  );
}

function Instrument({status, interval, reload, traffic, live, busy, phase, actions}: {
  status: Status; interval: number; reload: () => Promise<void>; traffic: boolean; live: boolean; busy: boolean;
  phase: string; actions: OrbActions
}) {
  const sample = useTraffic(status, live ? interval : 0, reload);
  const { graphics, budget } = useAppearance();
  const lightweight = graphics === "static" || budget === "light";
  const active = status.phase === "running";
  const card = <>
      {lightweight ? <span aria-hidden className="traffic-tint" /> :
        <GlassCard aria-hidden material="tinted" className="pointer-events-none absolute inset-0 -z-10 rounded-[inherit] bg-ice opacity-25" />}
      <Transfer rate={sample.down} total={sample.downTotal} />
      <Transfer up rate={sample.up} total={sample.upTotal} />
    </>;
  return <>
    <Elapsed phase={phase} start={active ? status.startedAt : undefined} live={live} orb={
      <OrbControl t={t} actions={actions} running={active} phase={phase} busy={busy} profile={status.profile?.name}
        mode={modes.find(m => m.value === status.mode)?.label ?? ""} up={sample.up} down={sample.down}>
        <Orb connected={active} busy={busy} up={sample.up} down={sample.down}/>
      </OrbControl>}/>
    {traffic && (active ? <TrafficTimeline t={t} call={readWindow}>
      <button type="button" className="traffic" aria-label={t("打开流量时间轴", "Open traffic timeline")}>{card}</button>
    </TrafficTimeline> : <div className="traffic">{card}</div>)}
  </>;
}

function ConnectionDetails({ status }: { status: Status }) {
  const mode = modes.find((m) => m.value === status.mode)?.label;
  const network = status.phase === "running" ? status.network : undefined;
  return (
    <GlassDialog>
      <GlassDialogTrigger asChild>
        <HeaderButton iconOnly aria-label={t("连接详情", "Connection details")}
          icon={<ChartNoAxesCombined aria-hidden />} className="bg-glacier text-accent" />
      </GlassDialogTrigger>
      <GlassDialogContent>
        <GlassDialogTitle>{t("连接详情", "Connection details")}</GlassDialogTitle>
        <GlassDialogDescription>{phases[status.phase]}</GlassDialogDescription>
        <dl className="details min-h-0 overflow-y-auto">
          <dt>{t("分流策略", "Routing")}</dt><dd>{mode}</dd>
          <dt>{t("当前配置", "Profile")}</dt><dd>{status.profile?.name ?? t("尚未导入", "None")}</dd>
          <dt>{t("内核", "Core")}</dt><dd>Mihomo</dd>
          {network && <>
            <dt>{t("流量接管", "Traffic capture")}</dt><dd>{trafficLabel(network)}</dd>
            {network.systemProxy && <>
              <dt>{t("本机代理", "Local proxy")}</dt><dd>127.0.0.1:{network.proxyPort}</dd>
            </>}
            <dt>{network.tunEnabled ? t("TUN 地址族", "TUN families") : t("内核地址族", "Core families")}</dt>
            <dd>{network.ipv6 ? "IPv4 + IPv6" : "IPv4"}</dd>
            <dt>{t("内核 DNS", "Core DNS")}</dt><dd>{!network.dnsEnabled ? t("系统 DNS", "System DNS") : network.dnsIpv6 ? "A + AAAA" : "A"}</dd>
            {network.tunEnabled && <><dt>MTU</dt><dd>{network.mtu}</dd></>}
          </>}
        </dl>
        <GlassDialogFooter>
          <GlassDialogClose variant="solid" className="bg-graphite!">{t("关闭", "Close")}</GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}

export function Home({
  client,
  openProfile, openProxies, openRequests,
  interval,
  traffic,
  live,
}: {
  client: ProxyClient;
  openProfile: () => void;
  openProxies: () => void;
  openRequests: () => void;
  interval: number;
  traffic: boolean;
  live: boolean;
}) {
  const { status, busy, locked, run, reload } = client;
  const { budget,graphics } = useAppearance();
  const active = status.phase === "running";
  const [tapToConnect] = useState(() => localStorage.getItem("tapToConnect") === "on");
  const connecting = busy === "start" || status.phase === "starting";
  const label = busy === "start" ? t("等待授权", "Awaiting permission") : busy === "stop" ? phases.stopping :
    status.phase === "stopped" && status.stoppedBy === "time" ? t("计时结束，已断开","Timer ended · disconnected") :
    status.phase === "stopped" && status.stoppedBy === "volume" ? t("达到流量上限，已断开","Data limit reached · disconnected") : phases[status.phase];
  return (
    <section className="home" data-connecting={connecting} data-active={active} data-stagger="">
      <header className="topbar page-header">
        <h1 className="relative -my-0.5 -ml-0.5 size-11"><button type="button" className="quick-brand" onClick={openCommands} aria-label={t("快速前往","Quick open")}><MetallicPaint staticIcon={graphics==="static"} /></button></h1>
        <div className="page-header-actions">
          {status.profile && (
            <HeaderButton
              aria-label={`${t("当前配置", "Current profile")} ${status.profile.name}`}
              className="min-w-0! shrink! px-3! [&>span]:min-w-0"
              icon={<Waypoints aria-hidden />}
              iconPosition="start"
              onClick={openProfile}
            >
              <span className="block min-w-0 truncate">{status.profile.name}</span>
            </HeaderButton>
          )}
          {active && <SessionLimits t={t} key={status.startedAt} call={sessionLimits}>
            {armed=><HeaderButton iconOnly aria-label={t("自动断开", "Auto disconnect")}
              title={armed?t("自动断开已开启","Auto disconnect enabled"):t("自动断开","Auto disconnect")}
              icon={<Timer aria-hidden className={armed?"limit-active":undefined}/>}/>}
          </SessionLimits>}
          <ConnectionDetails status={status} />
        </div>
      </header>
      <div className="connection" data-stagger="">
        <Instrument status={status} interval={interval} reload={reload} traffic={traffic} live={live}
          phase={label} busy={connecting || busy === "stop" || status.phase === "stopping"}
          actions={{profiles:openProfile,proxies:openProxies,requests:openRequests}}/>
        {status.profile && !active && !tapToConnect ? (
          <ConnectionSlide
            key={status.profile.id + (status.phase === "error" ? "-failed" : "")}
            size="lg"
            className="connection-action bg-glacier font-semibold! text-ink! data-[disabled]:opacity-100!"
            hint={false}
            shimmer={budget !== "still"}
            fillClassName="bg-graphite text-white"
            disabled={locked && busy !== "start"}
            resetAfter={1500}
            pendingLabel={t("等待授权", "Awaiting approval")}
            successLabel={t("正在连接", "Connecting")}
            errorLabel={t("滑动重试", "Slide to retry")}
            onConfirm={async () => {
              if (!(await run({ action: "start" }))) throw new Error(t("无法启动代理", "Could not start the proxy"));
            }}
          >
            {t("滑动启动代理", "Slide to connect")}
          </ConnectionSlide>
        ) : (
          <GlassButton
            size="lg"
            material="tinted"
            className="connection-action my-1 bg-graphite text-white disabled:opacity-100! aria-disabled:opacity-100!"
            icon={connecting || busy === "stop" ? <LoaderCircle className="animate-spin" /> : !status.profile ? <CloudDownload /> : undefined}
            iconPosition="start"
            disabled={locked}
            onClick={() => {
              if (active) void run({ action: "stop" });
              else if (status.profile) void run({ action: "start" });
              else openProfile();
            }}
          >
            {active ? t("断开代理", "Disconnect") : !status.profile ? t("添加配置", "Add profile")
              : connecting ? label : t("启动代理", "Connect")}
          </GlassButton>
        )}
      </div>
      {status.profile && (
        <div className="mode-picker" inert={locked} aria-disabled={locked}>
          <AdaptiveTabs
            aria-label={t("代理模式", "Proxy mode")}
            size="lg"
            options={modes}
            value={client.pendingMode ?? status.mode}
            className="w-full bg-glacier! [&_[role=radio]]:flex-1 [&_[role=radio]]:px-2! [&_[aria-checked=true]]:text-accent! [&_[aria-checked=false]]:text-muted!"
            highlightClassName="bg-paper shadow-sm"
            onValueChange={(mode) => {
              if (!locked && mode !== status.mode) void run({ action: "setMode", mode });
            }}
          />
        </div>
      )}
    </section>
  );
}
