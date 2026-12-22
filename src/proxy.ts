import { nativeMessage, t } from "@/locale";
import { dismissRequestFailure, notifyFailure, notifyImportFailure, notifyRequestFailure, withPendingFeedback } from "@/feedback";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export const intervals = [
  { value: "1000", get label() { return t("每秒", "1 s"); } },
  { value: "2000", get label() { return t("每 2 秒", "2 s"); } },
  { value: "5000", get label() { return t("每 5 秒", "5 s"); } },
];

export const modes = [
  { value: "rule", get label() { return t("规则", "Rule"); } },
  { value: "global", get label() { return t("全局", "Global"); } },
  { value: "direct", get label() { return t("直连", "Direct"); } },
] as const;

type Mode = (typeof modes)[number]["value"];
export type Stats = {
  stoppedBy?: "time" | "volume";
  phase: "stopped" | "starting" | "running" | "stopping" | "error";
  error?: string;
  startedAt?: number;
  upTotal: number;
  downTotal: number;
};
export type Profile = {
  id: string;
  name: string;
  updatedAt: number;
  pinned?: boolean;
  local?: boolean;
  favoriteNodes?: string[];
  expiresAt?: number;
  remainingPercent?: number;
  overridden?: boolean;
  overrideRevision?: number;
};
type TrafficSettings = { tunEnabled: boolean; systemProxy: boolean; proxyPort: number };
export type NetworkPlan = TrafficSettings & { ipv6: boolean; dnsEnabled: boolean; dnsIpv6: boolean; mtu: number };

export function trafficLabel({ tunEnabled, systemProxy }: TrafficSettings) {
  if (!systemProxy) return tunEnabled ? "TUN" : t("未选择", "None");
  return tunEnabled ? t("TUN + 系统代理", "TUN + system proxy") : t("系统代理", "System proxy");
}
export type ProxyGroup = {
  name: string;
  selected: string;
  options: string[];
  icon?: string;
  type: string;
  selectable: boolean;
  implicit?: boolean;
  types?: Record<string, string>;
  dialers?: Record<string, string> | null;
};
export type Status = Stats & {
  profile?: Profile;
  profiles: Profile[];
  mode: Mode;
  groups: ProxyGroup[];
  network?: NetworkPlan;
  warning?: string;
  failedProfileIds?: string[];
};

type RefreshResult = {
  all: boolean;
  updated: Set<string>;
  failed: Set<string>;
};

type Command =
  | { action: "start" | "stop" | "refreshAllProfiles" }
  | { action: "refreshProfile" | "removeProfile" | "selectProfile"; id: string }
  | { action: "setProfileOverrides"; id: string; options: ProfileOverrides }
  | { action: "changeSubscription"; id: string; url: string }
  | { action: "importProfile"; url: string; name?: string }
  | { action: "importLocalProfile"; content: string; encoded: boolean; name: string }
  | { action: "organizeProfile"; id: string; name?: string; pinned?: boolean }
  | { action: "favoriteNode"; id: string; name: string; enabled: boolean }
  | { action: "selectProxy"; group: string; name: string }
  | { action: "setMode"; mode: Mode; compact?: boolean };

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
  | { action: "startDelayTest"; group: string; name: string; subset?: string[] }
  | { action: "delayResults" | "cancelDelayTest"; id: string };

export type RequestKind = "normal" | "dns";

export type OverrideChoice = "profile" | "on" | "off";
export type NetworkOverrides = {
  ipv6: OverrideChoice;
  dnsIpv6: OverrideChoice;
  dnsEnabled: OverrideChoice;
  concurrent: OverrideChoice;
  mtu: number;
  dns: string;
  dnsMode: "profile" | "fake-ip" | "redir-host" | "normal";
  dnsListen: string;
  dnsUseHosts: OverrideChoice;
  dnsUseSystemHosts: OverrideChoice;
  dnsRespectRules: OverrideChoice;
  dnsPreferH3: OverrideChoice;
  dnsCacheAlgorithm: "profile" | "arc" | "lru";
  fakeIpFilter: string;
  fakeIpFilterMode: "profile" | "blacklist" | "whitelist" | "rule";
  defaultNameserver: string;
  nameserver: string;
  fallback: string;
  proxyServerNameserver: string;
  directNameserver: string;
  prependRules: string;
};
export type ProfileOverrides = NetworkOverrides & import("./routing/model").RouteEdits & {
  enabled: boolean;
  bypassLan: boolean;
  sniffer: OverrideChoice;
  yaml: string;
};
export type NetworkSettings = TrafficSettings & {
  activeDnsEnabled?: boolean;
  systemProxySupported: boolean;
  access: "all" | "only" | "except";
  packages: string[];
  timeout: number;
  congestionControl: "" | "cubic" | "reno" | "bbr" | "bbr3";
  tunStack: "gvisor" | "system" | "mixed" | "mips";
  dnsHijack: boolean;
  bypassPrivateRoute: boolean;
  routeAddress: string;
  routeExcludeAddress: string;
  allowBypass: boolean;
  metered: boolean;
  proxyExclusions: string;
};

type Query =
  | { action: "setLanguage"; english: boolean }
  | { action: "installedApps" | "networkSettings" | "resources" }
  | { action: "appIcons"; packages: string[] }
  | { action: "requestApps"; uids: number[] }
  | { action: "usage"; clear: boolean }
  | { action: "setNetworkSettings"; options: NetworkSettings }
  | { action: "updateResource"; kind: "DNS"; name: string }
  | { action: "updateResource"; kind: "Geo"; options: {
      source: "meta" | "loyal" | "custom"; ipUrl: string; siteUrl: string; download: boolean;
    } }
  | { action: "exportBackup"; password: string; settings: string }
  | { action: "readBackup"; password: string }
  | { action: "finishRestore"; token: string; confirm: boolean }
  | { action: "requestLog"; kind: RequestKind; revision: number }
  | { action: "clearRequestLog"; kind: RequestKind }
  | { action: "inspectRules" | "trafficWindow" | "sessionLimits"; query: object }
  | { action: "sharing"; operation: string; address: string; port: number }
  | { action: "closeRequest"; id: string; time: number }
  | { action: "stats" | "status" | "readClipboard" | "addProxyTile" }
  | { action: "openRepository"; repository?: string }
  | { action: "updateCheck" }
  | { action: "updateDownload" | "updateInstall"; version: string }
  | { action: "runtimeProfile" }
  | { action: "profileSource" | "profileOverrides" | "subscriptionLink"; id: string }
  | { action: "setAppearance"; mode: "system" | "light" | "dark" };

export function request<T>(request: Command | DelayCommand | Query) {
  return invoke<T>("proxy_request", { request });
}

export const readWindow = (query: object) => request<import("./timeline").WindowData>({action:"trafficWindow",query});

import {removeStalePaths} from "./routing/chainLibrary"

export function useProxy(trafficVisible: boolean) {
  const [snapshot, setStatus] = useState<Status | undefined>(android ? undefined : initial);
  const status = snapshot ?? initial;
  const profileIds=snapshot && snapshot!==initial ? JSON.stringify(snapshot.profiles.map(p=>p.id)) : undefined;
  useEffect(()=>{if(profileIds)removeStalePaths(JSON.parse(profileIds))},[profileIds]);
  const [busy, setBusy] = useState<Command | null>(null);
  const [refreshResult, setRefreshResult] = useState<RefreshResult>();
  useEffect(() => {
    if (!refreshResult) return;
    const timer = window.setTimeout(() => setRefreshResult(undefined), 1700);
    return () => clearTimeout(timer);
  }, [refreshResult]);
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
        setError(t("无法读取代理状态，请重新打开应用。", "Cannot read VPN status. Reopen the app."));
      }
    }
  }, []);

  const run = useCallback(async (command: Command) => {
    if (pending.current) return false;
    if (!android) {
      setError(t("请在 Android 应用中使用代理功能。", "Use the Android app to connect."));
      return false;
    }
    ++revision.current;
    pending.current = true;
    setBusy(command);
    setError("");
    const refreshing = command.action === "refreshProfile" || command.action === "refreshAllProfiles";
    const importing = command.action === "importProfile" || command.action === "importLocalProfile";
    if (refreshing) setRefreshResult(undefined);
    if (command.action === "selectProfile" || command.action === "removeProfile") dismissRequestFailure();
    try {
      if (command.action === "favoriteNode") {
        await request(command);
        setStatus(old => {
          if (!old?.profile || old.profile.id !== command.id) return old;
          const nodes = new Set(old.profile.favoriteNodes);
          if (command.enabled) nodes.add(command.name);
          else nodes.delete(command.name);
          return { ...old, profile: { ...old.profile, favoriteNodes: [...nodes] } };
        });
        return true;
      }
      if (command.action === "setMode") {
        // Changing the routing mode leaves the groups and their selections intact.
        const { mode } = await request<Pick<Status, "mode">>({ ...command, compact: true });
        setStatus(old => old && ({ ...old, mode }));
        return true;
      }
      if (command.action === "selectProxy") {
        // The native selector validates and persists the change. Keep untouched
        // groups referentially stable, even for profiles with thousands of nodes.
        const { phase, upTotal, downTotal, startedAt, error } = await request<Stats>(command);
        setStatus(old => old && ({
          ...old, phase, upTotal, downTotal, startedAt, error,
          groups: old.groups.map(group => group.name === command.group
            ? { ...group, selected: command.name } : group),
        }));
        return true;
      }
      const work = request<Status>(command);
      const animate = refreshing || importing || command.action === "setProfileOverrides";
      const next = await (animate ? withPendingFeedback(work) : work);
      setStatus(next);
      if (refreshing) {
        const all = command.action === "refreshAllProfiles";
        const failed = new Set(next.failedProfileIds);
        const targets = command.action === "refreshProfile" ? [command.id] : next.profiles.filter(profile => !profile.local).map(profile => profile.id);
        // Older native builds only report a warning. Never claim that an
        // unknown subset of a batch succeeded.
        if (!next.warning || failed.size) {
          setRefreshResult({ all, updated: new Set(targets.filter(id => !failed.has(id))), failed });
        }
        if (next.warning) notifyRequestFailure(nativeMessage(next.warning), true);
        return !next.warning;
      }
      if (next.warning) setError(next.warning);
      return true;
    } catch (cause) {
      const message = typeof cause === "string" ? cause : "操作失败，请重试。";
      if (importing) {
        notifyImportFailure(nativeMessage(message));
      } else if (refreshing || command.action === "selectProfile" || command.action === "removeProfile") {
        notifyRequestFailure(nativeMessage(message));
      } else if (command.action === "changeSubscription" || command.action === "setProfileOverrides" || command.action === "organizeProfile" || command.action === "favoriteNode") {
        notifyFailure(nativeMessage(message));
      } else {
        setError(message);
      }
      if (command.action !== "setMode" && command.action !== "selectProxy") {
        // A failed restart can restore the previous connection with a fresh start time.
        const restored = await request<Status>({ action: "status" }).catch(() => undefined);
        if (restored) setStatus(restored);
      }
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
    window.addEventListener("proxychange", resume);
    return () => {
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("proxychange", resume);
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
          if (!cancelled && (status.phase !== stats.phase || status.startedAt !== stats.startedAt)) await reload();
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
  }, [transitioning, reload, status.phase, status.startedAt, trafficVisible]);

  const clearError = useCallback(() => setError(""), []);
  return useMemo(() => ({
    ready: snapshot !== undefined,
    status,
    run,
    reload,
    busy: busy?.action,
    busyId: busy && "id" in busy ? busy.id : undefined,
    refreshResult,
    // The tab follows the tap immediately. Only a native reply commits the mode.
    pendingMode: busy?.action === "setMode" ? busy.mode : undefined,
    locked: !!busy || transitioning,
    error: error || status.error,
    clearError,
  }), [snapshot, status, run, reload, busy, refreshResult, transitioning, error, clearError]);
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
