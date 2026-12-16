import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "@/components/liquid-glass/glass-toast"
import { translateCurrent as t } from "@/i18n"
import { messageOf, runtime, type AppUpdate } from "@/runtime"

const interval = 6 * 60 * 60 * 1000
const retry = 15 * 60 * 1000
const checkedKey = "lgclash.windows.update.checked"
const announcedKey = "lgclash.windows.update.announced"

type Phase = "idle" | "checking" | "downloading" | "opening"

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
  const [release, setRelease] = useState<AppUpdate>()
  const [error, setError] = useState("")
  const busy = useRef(false)
  const auto = useRef(automatic)
  const due = useRef(0)

  const retrieve = useCallback(async () => {
    if (!release?.available || !release.canDownload || busy.current) return
    busy.current = true
    setPhase(release.ready ? "opening" : "downloading")
    setError("")
    try {
      if (release.ready) {
        const result = await runtime.openUpdate(release.latestVersion)
        if (!result.launched) throw new Error(t("无法打开更新目录。", "Could not open the updates folder."))
      } else {
        const result = await runtime.downloadUpdate(release.latestVersion)
        if (!result.ready || result.latestVersion !== release.latestVersion)
          throw new Error(t("版本已变更，请重新检查。", "The version has changed. Check again."))
        setRelease(result)
        toast.success(t("更新包已下载并通过 SHA-256 校验。", "The download passed SHA-256 verification."))
      }
    } catch (error) {
      if (release.ready) setRelease({ ...release, ready: false })
      setError(messageOf(error))
      toast.error(t("更新失败", "Update failed"), { description: messageOf(error) })
    } finally {
      setPhase("idle")
      busy.current = false
    }
  }, [release])

  const check = useCallback(async (manual: boolean) => {
    if (!enabled || busy.current) return
    busy.current = true
    setPhase("checking")
    setError("")
    try {
      const next = await runtime.checkUpdate()
      if (!manual && !auto.current) return
      setRelease(next)
      remember(checkedKey, String(Date.now()))
      due.current = Date.now() + interval
      if (next.available && (manual || cached(announcedKey) !== next.latestVersion)) {
        remember(announcedKey, next.latestVersion)
        toast.success(t(`发现 Windows 版 v${next.latestVersion}`, `Windows v${next.latestVersion} is available`), {
          action: { label: t("查看更新", "View update"), onAction: () => { window.location.hash = "settings" } },
        })
      } else if (manual && !next.published) {
        toast.info(t("GitHub 暂未发布 Windows x64 安装包。", "GitHub has no Windows x64 packages yet."))
      } else if (manual && !next.available) {
        toast.success(t("当前已是最新版本", "You’re up to date"))
      }
    } catch (error) {
      due.current = Date.now() + retry
      if (manual) {
        setError(messageOf(error))
        toast.error(t("检查更新失败", "Could not check for updates"), { description: messageOf(error) })
      }
    } finally {
      setPhase("idle")
      busy.current = false
    }
  }, [enabled])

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

  return { phase, release, error, check: () => check(true), retrieve }
}

export type AppUpdates = ReturnType<typeof useAppUpdates>
