import { useEffect, useRef, useState } from "react"
import { windowsHandler } from "@/windows"
import { confirmTunService } from "@/components/TunModeControl"
import { effectiveContent, type ProfileOverrides } from "@/profileOverrides"
import { sweepAction } from "@/effects/actionSweep"
import { normalizeGraphicsAcceleration } from "@/effects/graphics"
import { normalizeColors } from "@/effects/palette/theme"
import { normalizeCursorEffect } from "@/effects/cursors/catalog"
import { normalizeFont } from "@/fonts"
import { normalizeLanguage, translate } from "@/i18n"
import { toast } from "@/components/liquid-glass/glass-toast"
import {
  appVersion, cleanProfileURL, defaultPreferences, isDesktop, messageOf, prepareImportedProfile, runtime,
  type AppData, type Mode, type Preferences, type Profile, type ProfileInput, type RuntimeStatus,
} from "@/runtime"

const emptyData: AppData = { profiles: [], activeId: null, preferences: defaultPreferences }

export class TunServiceError extends Error {}

const approvalRequired = "请在系统设置的登录项与扩展中允许 Lgclash 在后台运行。"

export function useWorkspace() {
  const [data, setData] = useState(emptyData)
  const [status, setStatus] = useState<RuntimeStatus>({ platform: windowsHandler() ? "windows" : "web", running: false, version: appVersion })
  const [ready, setReady] = useState(false)
  const [loadError, setLoadError] = useState<string>()
  const [pending, setPending] = useState<null | "start" | "stop" | "change">(null)
  const transaction = useRef(false)
  const statusEpoch = useRef(0)

  useEffect(() => {
    let active = true
    let timer = 0
    let revision = 0

    const updateStatus = async () => {
      const call = ++revision
      const epoch = statusEpoch.current
      if (document.visibilityState === "visible" && !transaction.current) {
        try {
          const snapshot = await runtime.status()
          if (active && call === revision && epoch === statusEpoch.current && !transaction.current) {
            // An unchanged poll shouldn't wake every animation and control in the workspace.
            const keys = Object.keys(snapshot) as (keyof RuntimeStatus)[]
            setStatus((previous) => keys.length === Object.keys(previous).length && keys.every((key) => previous[key] === snapshot[key])
              ? previous : snapshot)
          }
        } catch (error) {
          if (active && call === revision && epoch === statusEpoch.current && !transaction.current) {
            setStatus((previous) => ({ ...previous, error: messageOf(error) }))
          }
        }
      }
      if (active && call === revision) timer = window.setTimeout(updateStatus, 1600)
    }

    void runtime.loadData()
      .then((stored) => {
        if (active && stored) {
          const preferences = { ...defaultPreferences, ...stored.preferences }
          const glassTransparency = Number.isFinite(preferences.glassTransparency)
            ? Math.max(0, Math.min(100, Math.round(preferences.glassTransparency)))
            : defaultPreferences.glassTransparency
          setData({
            ...stored,
            preferences: { ...preferences, glassTransparency, cursor: normalizeCursorEffect(preferences.cursor), colors: normalizeColors(preferences.colors), tun: preferences.tun === true,
              language: normalizeLanguage(preferences.language), font: normalizeFont(preferences.font),
              graphicsAcceleration: normalizeGraphicsAcceleration(preferences.graphicsAcceleration),
              // Older previews stored true even when no Windows update switch existed.
              automaticUpdates: preferences.windowsUpdateOptIn === true && preferences.automaticUpdates === true },
          })
        }
        if (active) setReady(true)
      })
      .catch((error: unknown) => { if (active) setLoadError(messageOf(error)) })

    const wake = () => {
      window.clearTimeout(timer)
      void updateStatus()
    }
    wake()
    document.addEventListener("visibilitychange", wake)
    return () => {
      active = false
      window.clearTimeout(timer)
      document.removeEventListener("visibilitychange", wake)
    }
  }, [])

  const t = (chinese: string, english: string) => translate(data.preferences.language, chinese, english)
  const activeProfile = data.profiles.find(({ id }) => id === data.activeId)

  async function save(next: AppData) {
    await runtime.saveData(next)
    setData(next)
  }

  async function exclusive<T>(kind: NonNullable<typeof pending>, operation: () => Promise<T>) {
    if (transaction.current) throw new Error(t("另一项更改正在进行，请稍候。", "Another change is in progress. Please wait."))
    if (!ready) throw new Error(loadError ?? t("配置正在载入。", "Profiles are loading."))
    transaction.current = true
    statusEpoch.current++
    setPending(kind)
    try {
      return await operation()
    } finally {
      transaction.current = false
      setPending(null)
    }
  }

  async function manageService(remove: boolean) {
    if (status.platform === "windows" && status.running) {
      throw new TunServiceError(t("请先断开连接，再管理 TUN 服务。", "Disconnect before managing the TUN service."))
    }
    let next: RuntimeStatus
    try {
      next = await runtime.manageTunService(remove)
    } catch (error) {
      // A failed install can leave a service waiting for background approval.
      const latest = await runtime.status().catch(() => undefined)
      if (latest) setStatus(latest)
      throw new TunServiceError(messageOf(error))
    }
    setStatus(next)
    if (remove && next.platform === "windows") {
      if (next.tunService !== "missing") throw new TunServiceError(t("未能卸载 TUN 服务。", "Could not uninstall the TUN service."))
      if (data.preferences.tun) {
        await save({ ...data, preferences: { ...data.preferences, tun: false, localOnlyConfirmed: false } })
      }
    }
    if (!remove && next.tunService !== "ready") {
      throw new TunServiceError(messageOf(next.tunService === "approval" ? approvalRequired : "TUN 服务未能就绪，请在设置中重试修复。"))
    }
  }

  async function prepareTunnel(preferences: Preferences) {
    if (!isDesktop(status.platform) || !preferences.tun) return
    const snapshot = await runtime.status()
    setStatus(snapshot)
    if (snapshot.platform === "windows" && snapshot.tunService !== "ready") {
      if (snapshot.running) throw new TunServiceError(t("请先断开连接，然后在设置中安装或修复 TUN 服务。", "Disconnect first, then install or repair the TUN service in Settings."))
      const action = snapshot.tunService === "repair" ? "repair" : "install"
      if (!await confirmTunService(action)) throw new TunServiceError(t("已取消服务安装或修复。", "Service installation or repair was cancelled."))
      await manageService(false)
      return
    }
    if (snapshot.tunConflict) throw new TunServiceError(messageOf("其他代理正在使用虚拟网卡，请先关闭它的 TUN 模式。"))
    if (snapshot.tunService === "approval") throw new TunServiceError(messageOf(approvalRequired))
    if (snapshot.tunService === "missing" || snapshot.tunService === "repair") await manageService(false)
  }

  function showConnection(next: RuntimeStatus) {
    setStatus(next)
    if (next.routeWarning) toast.warning(messageOf(next.routeWarning))
  }

  async function connect(profile: Profile, preferences: Preferences) {
    showConnection(await runtime.start(effectiveContent(profile), preferences, profile.id, profile.failoverGroup))
  }

  async function disconnect() {
    setStatus(await runtime.stop())
  }

  async function applyProfile(next: AppData) {
    const profile = next.profiles.find(({ id }) => id === next.activeId)
    if (!status.running || (activeProfile && profile && profile.id === activeProfile.id && effectiveContent(profile) === effectiveContent(activeProfile))) {
      await save(next)
      return
    }
    await disconnect()
    try {
      if (profile) await connect(profile, next.preferences)
      await save(next)
    } catch (error) {
      try {
        await disconnect()
        if (activeProfile) await connect(activeProfile, data.preferences)
      } catch (rollbackError) {
        toast.error(t("恢复原配置失败", "Could not restore the previous profile"), { description: messageOf(rollbackError) })
      }
      throw error
    }
  }

  async function importProfile(input: ProfileInput, button: Element | null, close: () => void) {
    async function persist() {
      const url = input.source ? cleanProfileURL(input.source) : undefined
      if (url && data.profiles.some(({ source }) => source === url.href)) {
        throw new Error(t("这条订阅链接已经添加。", "This subscription URL has already been added."))
      }
      const fetched = url ? await runtime.fetchProfile(url.href, input.ageSecretKey) : undefined
      const profile: Profile = {
        id: crypto.randomUUID(),
        name: input.name?.trim().slice(0, 96) || fetched?.name?.slice(0, 96) || url?.hostname || t("本地配置", "Local profile"),
        source: url?.href,
        content: fetched?.content ?? await prepareImportedProfile(input.content ?? "", input.ageSecretKey, input.encoding),
        updatedAt: Date.now(),
        userInfo: fetched?.userInfo,
        ageSecretKey: url ? input.ageSecretKey : undefined,
      }
      const next = { ...data, profiles: [...data.profiles, profile], activeId: data.activeId ?? profile.id }
      await runtime.saveData(next)
      return { next, profile }
    }
    await exclusive("change", () => sweepAction(button, persist(), ({ next, profile }) => {
      setData(next)
      close()
      toast.success(t("已导入配置", "Profile imported"), { description: profile.name })
    }))
  }

  async function refreshed(profile: Profile): Promise<Profile> {
    if (!profile.source) throw new Error(t("本地文件无需同步。", "Local files do not need subscription updates."))
    const result = await runtime.fetchProfile(profile.source, profile.ageSecretKey)
    const effectiveConfig = profile.overrides?.enabled
      ? await runtime.previewOverrides(result.content, profile.overrides)
      : undefined
    return { ...profile, content: result.content, effectiveConfig, userInfo: result.userInfo, updatedAt: Date.now() }
  }

  async function refreshProfile(id: string) {
    await exclusive("change", async () => {
      const profile = data.profiles.find((item) => item.id === id)
      if (!profile) return
      const update = await refreshed(profile)
      await applyProfile({ ...data, profiles: data.profiles.map((item) => item.id === id ? update : item) })
      toast.success(t("订阅已同步", "Subscription updated"), { description: profile.name })
    })
  }

  async function refreshAll() {
    await exclusive("change", async () => {
      const remote = data.profiles.filter((profile) => profile.source)
      const results = await Promise.allSettled(remote.map(refreshed))
      const updates = new Map<string, Profile>()
      for (const result of results) {
        if (result.status === "fulfilled") updates.set(result.value.id, result.value)
      }
      if (updates.size) {
        await applyProfile({ ...data, profiles: data.profiles.map((profile) => updates.get(profile.id) ?? profile) })
      }
      if (updates.size !== remote.length) {
        throw new Error(t(`已更新 ${updates.size} 项，${remote.length - updates.size} 项订阅同步失败。`, `Updated ${updates.size} subscriptions. ${remote.length - updates.size} failed.`))
      }
      toast.success(t(`已同步 ${updates.size} 项订阅`, `${updates.size} ${updates.size === 1 ? "subscription" : "subscriptions"} updated`))
    })
  }

  async function previewOverrides(id: string, overrides: ProfileOverrides) {
    const profile = data.profiles.find((item) => item.id === id)
    if (!profile) throw new Error(translate(data.preferences.language, "配置已不存在。", "This profile no longer exists."))
    return runtime.previewOverrides(profile.content, overrides)
  }

  async function saveOverrides(id: string, overrides: ProfileOverrides) {
    await exclusive("change", async () => {
      const effectiveConfig = await previewOverrides(id, overrides)
      await applyProfile({
        ...data,
        profiles: data.profiles.map((profile) => profile.id === id
          ? { ...profile, overrides, effectiveConfig: overrides.enabled ? effectiveConfig : undefined }
          : profile),
      })
      toast.success(translate(data.preferences.language, "配置覆写已保存", "Profile overrides saved"))
    })
  }

  function setFailoverGroup(group: string) {
    return exclusive("change", async () => {
      if (!activeProfile || status.platform !== "macos") return
      const previous = activeProfile.failoverGroup ?? ""
      if (group === previous) return
      if (status.running) await runtime.setFailoverGroup(group)
      try {
        await save({
          ...data,
          profiles: data.profiles.map((profile) => profile.id === activeProfile.id
            ? { ...profile, failoverGroup: group || undefined } : profile),
        })
      } catch (error) {
        if (status.running) await runtime.setFailoverGroup(previous)
        throw error
      }
    })
  }

  async function selectProfile(id: string) {
    await exclusive("change", async () => {
      if (data.activeId === id || !data.profiles.some((profile) => profile.id === id)) return
      await applyProfile({ ...data, activeId: id })
    })
  }

  async function deleteProfile(id: string) {
    await exclusive("change", async () => {
      const profiles = data.profiles.filter((profile) => profile.id !== id)
      const activeId = data.activeId === id ? profiles[0]?.id ?? null : data.activeId
      await applyProfile({ ...data, profiles, activeId })
      toast.success(t("配置已删除", "Profile removed"))
    })
  }

  async function savePreferences(preferences: Preferences) {
    await exclusive("change", async () => {
      const previous = data.preferences
      if (preferences.tun || preferences.systemProxy) preferences = { ...preferences, localOnlyConfirmed: false }
      const restart = status.running && isDesktop(status.platform) &&
        (preferences.mixedPort !== previous.mixedPort || preferences.tun !== previous.tun)
      const changeRunningMode = status.running && preferences.mode !== previous.mode
      const changeSystemProxy = isDesktop(status.platform) && (status.running || status.systemProxy) &&
        preferences.systemProxy !== previous.systemProxy && preferences.systemProxy !== Boolean(status.systemProxy)
      // Authorize on explicit enable, before changing a preference or dropping the current connection.
      if (restart || (preferences.tun && !previous.tun)) await prepareTunnel(preferences)
      try {
        if (restart && activeProfile) {
          await disconnect()
          await connect(activeProfile, preferences)
        } else {
          if (changeRunningMode) await runtime.setMode(preferences.mode)
          if (changeSystemProxy) await runtime.setSystemProxy(preferences.systemProxy)
        }
        await save({ ...data, preferences })
      } catch (error) {
        try {
          if (restart && activeProfile) {
            await disconnect()
            await connect(activeProfile, previous)
          } else {
            if (changeRunningMode) await runtime.setMode(previous.mode)
            if (changeSystemProxy) await runtime.setSystemProxy(Boolean(status.systemProxy))
          }
        } catch (rollbackError) {
          toast.error(t("恢复代理设置失败", "Could not restore proxy settings"), { description: messageOf(rollbackError) })
        }
        throw error
      }
      if (restart || changeRunningMode || changeSystemProxy) setStatus(await runtime.status().catch(() => status))
    })
  }

  return {
    data, status, ready, loadError, pending, activeProfile,
    manageTunService: (remove: boolean) => exclusive("change", () => manageService(remove)),
    start: (button: Element | null, route?: "system" | "tun" | "local") => exclusive("start", async () => {
      if (!activeProfile) throw new Error(t("请先导入一份配置。", "Import a profile first."))
      const preferences = route ? {
        ...data.preferences, systemProxy: route === "system", tun: route === "tun", localOnlyConfirmed: route === "local",
      } : data.preferences
      const work = async (profile: Profile) => {
        await prepareTunnel(preferences)
        const next = await runtime.start(effectiveContent(profile), preferences, profile.id, profile.failoverGroup)
        if (route) {
          try {
            await runtime.saveData({ ...data, preferences })
          } catch (error) {
            await disconnect()
            throw error
          }
        }
        return next
      }
      await sweepAction(button, work(activeProfile), (next) => {
        if (route) setData({ ...data, preferences })
        showConnection(next)
        setPending(null)
      })
    }),
    stop: () => exclusive("stop", disconnect),
    setMode: (mode: Mode) => savePreferences({ ...data.preferences, mode }),
    setFailoverGroup, savePreferences, importProfile, refreshProfile, refreshAll, selectProfile, deleteProfile, previewOverrides, saveOverrides,
  }
}
