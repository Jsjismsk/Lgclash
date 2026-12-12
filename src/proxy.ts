import { invoke, isTauri } from "@tauri-apps/api/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export const intervals = [
  { value: "1000", label: "每秒" },
  { value: "2000", label: "每 2 秒" },
  { value: "5000", label: "每 5 秒" },
];

export const modes = [
  { value: "rule", label: "规则" },
  { value: "global", label: "全局" },
  { value: "direct", label: "直连" },
] as const;

type Mode = (typeof modes)[number]["value"];
export type Stats = {
  phase: "stopped" | "starting" | "running" | "stopping" | "error";
  error?: string;
  startedAt?: number;
  upTotal: number;
  downTotal: number;
};
export type Status = Stats & {
  profile?: { name: string; updatedAt: number };
  mode: Mode;
  groups: { name: string; selected: string; options: string[] }[];
};

type Command =
  | { action: "start" | "stop" | "refreshProfile" | "removeProfile" }
  | { action: "importProfile"; url: string }
  | { action: "selectProxy"; group: string; name: string }
  | { action: "setMode"; mode: Mode };

const initial: Status = {
  phase: "stopped",
  groups: [],
  mode: "rule",
  downTotal: 0,
  upTotal: 0,
};
const android = isTauri() && /Android/i.test(navigator.userAgent);

function request<T>(request: Command | { action: "stats" | "status" | "pinRelayWidget" }) {
  return invoke<T>("proxy_request", { request });
}

export async function requestDesktopIcon() {
  if (!android) return false;
  return (await request<{ requested: boolean }>({ action: "pinRelayWidget" })).requested;
}

export function useProxy(trafficVisible: boolean) {
  const [status, setStatus] = useState(initial);
  const [busy, setBusy] = useState<Command["action"] | null>(null);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const revision = useRef(0);

  const reload = useCallback(async () => {
    if (!android || pending.current) return;
    const version = ++revision.current;
    try {
      const next = await request<Status>({ action: "status" });
      if (version === revision.current) setStatus(next);
    } catch {
      if (version === revision.current) setError("无法读取代理状态，请重新打开应用。");
    }
  }, []);

  const run = useCallback(async (command: Command) => {
    if (pending.current) return false;
    if (!android) {
      setError("请在 Android 应用中使用代理功能。");
      return false;
    }
    ++revision.current;
    pending.current = true;
    setBusy(command.action);
    setError("");
    try {
      setStatus(await request<Status>(command));
      return true;
    } catch (cause) {
      setError(typeof cause === "string" ? cause : "操作失败，请重试。");
      return false;
    } finally {
      pending.current = false;
      setBusy(null);
    }
  }, []);

  useEffect(() => {
    void reload();
    const resume = () => {
      if (!document.hidden) void reload();
    };
    document.addEventListener("visibilitychange", resume);
    return () => document.removeEventListener("visibilitychange", resume);
  }, [reload]);

  const transitioning = status.phase === "starting" || status.phase === "stopping";
  useEffect(() => {
    if (!transitioning && (status.phase !== "running" || trafficVisible)) return;
    let cancelled = false;
    let timer: number;
    const check = async () => {
      if (!document.hidden && !pending.current) {
        try {
          const stats = await request<Stats>({ action: "stats" });
          if (!cancelled && status.phase !== stats.phase) await reload();
        } catch {
          if (!cancelled) await reload();
        }
      }
      if (!cancelled) timer = window.setTimeout(check, transitioning ? 500 : 4000);
    };
    timer = window.setTimeout(check, transitioning ? 500 : 4000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [transitioning, reload, status.phase, trafficVisible]);

  // A tab change must not invalidate every inactive screen and its node list.
  return useMemo(() => ({
    status,
    run,
    reload,
    busy,
    locked: !!busy || transitioning,
    error: error || status.error,
    clearError: () => setError(""),
  }), [status, run, reload, busy, transitioning, error]);
}

export type ProxyClient = ReturnType<typeof useProxy>;

// Keep the per-second samples outside the rest of the view tree. Never queue
// another native request until the preceding sample has returned.
export function useTraffic(status: Status, interval: number, reload: () => Promise<void>) {
  const [sample, setSample] = useState<Stats & { up: number; down: number }>({
    down: 0,
    up: 0,
    ...status,
  });
  useEffect(() => {
    if (status.phase !== "running" || !interval) return;
    let previous: { time: number; stats: Stats } | undefined;
    let timer: number;
    let disposed = false;
    async function poll() {
      if (disposed || document.hidden) return;
      try {
        const stats = await request<Stats>({ action: "stats" });
        if (disposed) return;
        if (stats.phase !== "running" || stats.startedAt !== status.startedAt) {
          await reload();
        } else {
          const time = performance.now();
          const rate = (key: "upTotal" | "downTotal") =>
            previous
              ? (Math.max(0, stats[key] - previous.stats[key]) * 1000) /
                Math.max(1, time - previous.time)
              : 0;
          setSample({ ...stats, up: rate("upTotal"), down: rate("downTotal") });
          previous = { time, stats };
        }
      } catch {
        await reload();
      }
      if (!disposed) timer = window.setTimeout(poll, interval);
    }
    void poll();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [status, interval, reload]);

  return status.phase === "running" && sample.startedAt === status.startedAt
    ? sample
    : { ...status, up: 0, down: 0 };
}
