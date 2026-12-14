import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "@/components/liquid-glass/glass-toast"
import { translateCurrent as t } from "@/i18n"
import { messageOf, runtime } from "@/runtime"

const interval = 6 * 60 * 60 * 1000
const retry = 15 * 60 * 1000
const checkedKey = "lgclash.macos.update.checked"
const announcedKey = "lgclash.macos.update.announced"

type Phase = "idle" | "checking" | "downloading" | "latest" | "opening"

// File-backed WebViews may not provide persistent browser storage. Only
// check timestamps and notifications depend on it, never the update itself.
function cached(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}

function remember(key: string, value?: string) {
  try {
    if (value === undefined) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch { /* Keep the in-session schedule. */ }
}

function nextCheck() {
  const last = Number(cached(checkedKey))
  return last > 0 && last <= Date.now() ? last + interval : 0
}

export function useAppUpdates(enabled: boolean, automatic: boolean) {
  const [phase, setPhase] = useState<Phase>("idle")
  const [ready, setReady] = useState("")
  const busy = useRef(false)
  const auto = useRef(automatic)
  const due = useRef(0)

  const open = useCallback(async (version: string) => {
    if (!version || busy.current) return
    busy.current = true
    setPhase("opening")
    try {
      const result = await runtime.openUpdate(version)
      if (!result.launched) throw new Error("无法打开安装包，请重新下载。")
    } catch (error) {
      setReady("")
      due.current = 0
      toast.error(t("无法打开更新", "Could not open the update"), { description: messageOf(error) })
    } finally {
      setPhase("idle")
      busy.current = false
    }
  }, [])

  const check = useCallback(async (manual: boolean) => {
    if (!enabled) return
    if (busy.current) {
      if (manual) toast.info(t("更新请求正在进行，请稍候。", "An update request is in progress. Please wait."))
      return
    }
    busy.current = true
    setPhase("checking")
    try {
      const release = await runtime.checkUpdate()
      if (!manual && !auto.current) {
        setPhase("idle")
        return
      }
      if (!release.available) {
        setReady("")
        setPhase("latest")
        if (manual) toast.success(t("当前已是最新版本", "You’re up to date"))
        remember(checkedKey, String(Date.now()))
      } else {
        const version = release.latestVersion
        if (!release.ready) {
          setReady("")
          setPhase("downloading")
          const result = await runtime.downloadUpdate(version)
          if (!result.ready || result.latestVersion !== version) throw new Error("发布版本已变化，请重新检查更新。")
        }
        setReady(version)
        setPhase("idle")
        // Revalidate cached installers on the next launch, even within six hours.
        remember(checkedKey)
        if (manual || (auto.current && cached(announcedKey) !== version)) {
          remember(announcedKey, version)
          toast.success(t(`Lgclash v${version} 已下载`, `Lgclash v${version} downloaded`), {
            action: { label: t("打开安装包", "Open installer"), onAction: () => void open(version) },
          })
        }
      }
      due.current = Date.now() + interval
    } catch (error) {
      due.current = Date.now() + retry
      setPhase("idle")
      if (manual) toast.error(t("更新失败", "Update failed"), { description: messageOf(error) })
    } finally {
      busy.current = false
    }
  }, [enabled, open])

  useEffect(() => {
    const manual = () => {
      if (enabled && !busy.current) toast.info(t("正在检查更新…", "Checking for updates…"))
      void check(true)
    }
    window.addEventListener("lgclash:check-update", manual)
    return () => window.removeEventListener("lgclash:check-update", manual)
  }, [enabled, check])

  useEffect(() => {
    const turnedOn = !auto.current && automatic
    auto.current = automatic
    if (!enabled || !automatic) return
    due.current = turnedOn ? 0 : nextCheck()
    const whenDue = () => {
      if (!document.hidden && Date.now() >= due.current) void check(false)
    }
    const startup = window.setTimeout(whenDue, turnedOn ? 0 : 1800)
    const timer = window.setInterval(whenDue, retry)
    window.addEventListener("focus", whenDue)
    document.addEventListener("visibilitychange", whenDue)
    return () => {
      window.clearTimeout(startup)
      window.clearInterval(timer)
      window.removeEventListener("focus", whenDue)
      document.removeEventListener("visibilitychange", whenDue)
    }
  }, [enabled, automatic, check])

  return { phase, ready, check: () => check(true), open: () => open(ready) }
}

export type AppUpdates = ReturnType<typeof useAppUpdates>
