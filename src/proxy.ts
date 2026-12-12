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
export type Profile = { id: string; name: string; updatedAt: number };
export type ProxyGroup = {
  name: string;
  selected: string;
  options: string[];
  icon?: string;
  type: string;
  selectable: boolean;
  implicit?: boolean;
  types?: Record<string, string>;
};
export type Status = Stats & {
  profile?: Profile;
  profiles: Profile[];
  mode: Mode;
  groups: ProxyGroup[];
  warning?: string;
};

type Command =
  | { action: "start" | "stop" | "refreshAllProfiles" }
  | { action: "refreshProfile" | "removeProfile" | "selectProfile"; id: string }
  | { action: "importProfile"; url: string }
  | { action: "selectProxy"; group: string; name: string }
  | { action: "setMode"; mode: Mode };

const initial: Status = {
  phase: "stopped",
  profiles: [],
  groups: [],
  mode: "rule",
  downTotal: 0,
  upTotal: 0,
};
export const android = isTauri() && /Android/i.test(navigator.userAgent);

type DelayCommand =
  | { action: "startDelayTest"; group: string; name: string }
  | { action: "delayResults" | "cancelDelayTest"; id: string };

export type RequestKind = "normal" | "dns";

export type NetworkSettings = {
  access: "all" | "only" | "except";
  packages: string[];
  mtu: number;
  concurrent: "profile" | "on" | "off";
  bypassLan: boolean;
  dns: string;
  timeout: number;
};

type Query =
  | { action: "installedApps" | "networkSettings" | "resources" }
  | { action: "appIcons"; packages: string[] }
  | { action: "requestApps"; uids: number[] }
  | { action: "usage"; clear: boolean }
  | { action: "setNetworkSettings"; options: NetworkSettings }
  | { action: "updateResource"; kind: "Geo" | "DNS" | "Proxy" | "Rule"; name: string }
  | { action: "exportBackup"; password: string; settings: string }
  | { action: "readBackup"; password: string }
  | { action: "finishRestore"; token: string; confirm: boolean }
  | { action: "requestLog"; kind: RequestKind; revision: number }
  | { action: "clearRequestLog"; kind: RequestKind }
  | { action: "stats" | "status" | "openRepository" }
  | { action: "profileSource"; id: string }
  | { action: "setAppearance"; mode: "system" | "light" | "dark" };

export function request<T>(request: Command | DelayCommand | Query) {
  return invoke<T>("proxy_request", { request });
}

export function useProxy(trafficVisible: boolean) {
  const [snapshot, setStatus] = useState<Status | undefined>(android ? undefined : initial);
  const status = snapshot ?? initial;
  const [busy, setBusy] = useState<Command | null>(null);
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
      if (version === revision.current) {
        setStatus(current => current ?? initial);
        setError("无法读取代理状态，请重新打开应用。");
      }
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
    setBusy(command);
    setError("");
    try {
      const next = await request<Status>(command);
      setStatus(next);
      if (next.warning) setError(next.warning);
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
    if (!android) return;
    // Mount the home controls together once the first local profile is known.
    // A slow native bridge must not block opening the rest of the app.
    const timeout = window.setTimeout(() => setStatus(current => current ?? initial), 300);
    void reload().finally(() => clearTimeout(timeout));
    const resume = () => {
      if (!document.hidden) void reload();
    };
    document.addEventListener("visibilitychange", resume);
    return () => {
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange", resume);
    };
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

  const clearError = useCallback(() => setError(""), []);
  return useMemo(() => ({
    ready: snapshot !== undefined,
    status,
    run,
    reload,
    busy: busy?.action,
    busyId: busy && "id" in busy ? busy.id : undefined,
    // The tab follows the tap immediately. Only a native reply commits the mode.
    pendingMode: busy?.action === "setMode" ? busy.mode : undefined,
    locked: !!busy || transitioning,
    error: error || status.error,
    clearError,
  }), [snapshot, status, run, reload, busy, transitioning, error, clearError]);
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
