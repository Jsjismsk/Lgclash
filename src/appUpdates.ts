import { useCallback, useEffect, useRef, useState } from "react";
import { version } from "../package.json";
import { notifyRequestFailure, notifyUpdateReady, withPendingFeedback } from "@/feedback";
import { nativeMessage, t } from "@/locale";
import { android, request } from "@/proxy";

const autoKey = "automaticAppUpdates";
const checkedKey = "appUpdateCheckedAt";
const readyKey = "appUpdateReady";
const announcedKey = "appUpdateAnnounced";
const regularInterval = 6 * 60 * 60 * 1000;
const foregroundInterval = 15 * 60 * 1000;

function cachedVersion() {
  const cached = localStorage.getItem(readyKey) ?? "";
  return /^\d+\.\d+\.\d+$/.test(cached) && cached.localeCompare(version, "en", { numeric: true }) > 0 ? cached : "";
}

export function useAppUpdates() {
  const [automatic, setAutomatic] = useState(() => localStorage.getItem(autoKey) !== "off");
  const autoEnabled = useRef(automatic);
  const [phase, setPhase] = useState<"idle" | "checking" | "downloading" | "latest">("idle");
  const [ready, setReady] = useState(cachedVersion);
  const [needsPermission, setNeedsPermission] = useState(false);
  const [installing, setInstalling] = useState(false);
  const active = useRef(false);
  const nextCheckAt = useRef(Number(localStorage.getItem(checkedKey) ?? "0") + regularInterval);
  const activeInstall = useRef(false);

  const install = useCallback(async (release: string) => {
    if (activeInstall.current) return;
    activeInstall.current = true;
    setInstalling(true);
    try {
      const result = await request<{ needsPermission: boolean }>({ action: "updateInstall", version: release });
      setNeedsPermission(result.needsPermission);
    } catch (error) {
      notifyRequestFailure(typeof error === "string" ? nativeMessage(error) : t("无法打开系统安装界面。", "Could not open the Android installer."));
    } finally {
      activeInstall.current = false;
      setInstalling(false);
    }
  }, []);

  const check = useCallback(async (manual: boolean) => {
    if (!android || active.current || activeInstall.current) return;
    active.current = true;
    nextCheckAt.current = Date.now() + foregroundInterval;
    setPhase("checking");
    try {
      const query = request<{ available: boolean; latestVersion: string; ready: boolean }>({ action: "updateCheck" });
      const release = await (manual ? withPendingFeedback(query) : query);
      const checked = Date.now();
      nextCheckAt.current = checked + regularInterval;
      localStorage.setItem(checkedKey, String(checked));
      if (!release.available) {
        setReady("");
        localStorage.removeItem(readyKey);
        setPhase(manual ? "latest" : "idle");
        return;
      }
      if (!manual && !autoEnabled.current) {
        setPhase("idle");
        return;
      }
      const latest = release.latestVersion;
      if (!release.ready) {
        setPhase("downloading");
        const downloaded = await request<{ ready: boolean }>({ action: "updateDownload", version: latest });
        if (!downloaded.ready) throw new Error("Update not ready");
      }
      setReady(latest);
      localStorage.setItem(readyKey, latest);
      if (manual || (autoEnabled.current && localStorage.getItem(announcedKey) !== latest)) {
        localStorage.setItem(announcedKey, latest);
        notifyUpdateReady(latest, () => install(latest));
      }
      setPhase("idle");
    } catch (error) {
      nextCheckAt.current = Date.now() + foregroundInterval;
      setPhase("idle");
      if (manual) notifyRequestFailure(typeof error === "string" ? nativeMessage(error) : t("无法完成更新，请稍后重试。", "Could not download the update. Try again."));
    } finally {
      active.current = false;
    }
  }, [install]);

  const changeAutomatic = (enabled: boolean) => {
    autoEnabled.current = enabled;
    localStorage.setItem(autoKey, enabled ? "on" : "off");
    if (enabled) nextCheckAt.current = 0;
    setAutomatic(enabled);
  };

  useEffect(() => {
    if (!android || !automatic) return;
    const checkWhenDue = () => {
      if (document.visibilityState === "visible" && Date.now() >= nextCheckAt.current) void check(false);
    };
    const startup = window.setTimeout(checkWhenDue, 1800);
    const timer = window.setInterval(checkWhenDue, foregroundInterval);
    document.addEventListener("visibilitychange", checkWhenDue);
    window.addEventListener("focus", checkWhenDue);
    return () => {
      clearTimeout(startup);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", checkWhenDue);
      window.removeEventListener("focus", checkWhenDue);
    };
  }, [automatic, check]);

  return { automatic, changeAutomatic, phase, ready, needsPermission, installing, check, install };
}

export type AppUpdates = ReturnType<typeof useAppUpdates>;
