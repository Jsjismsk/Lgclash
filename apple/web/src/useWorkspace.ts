import { useEffect, useRef, useState } from "react"
import { normalizeCursorEffect } from "@/effects/cursors/catalog"
import { toast } from "@/components/liquid-glass/glass-toast"
import {
  appVersion, cleanProfileURL, defaultPreferences, messageOf, prepareImportedProfile, runtime,
  type AppData, type Mode, type Preferences, type Profile, type ProfileInput, type RuntimeStatus,
} from "@/runtime"

const emptyData: AppData = { profiles: [], activeId: null, preferences: defaultPreferences }

export function useWorkspace() {
  const [data, setData] = useState(emptyData)
  const [status, setStatus] = useState<RuntimeStatus>({ platform: "web", running: false, version: appVersion })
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
          if (active && call === revision && epoch === statusEpoch.current && !transaction.current) setStatus(snapshot)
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
            preferences: { ...preferences, glassTransparency, cursor: normalizeCursorEffect(preferences.cursor) },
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

  const activeProfile = data.profiles.find(({ id }) => id === data.activeId)

  async function save(next: AppData) {
    await runtime.saveData(next)
    setData(next)
  }

  async function exclusive<T>(kind: NonNullable<typeof pending>, operation: () => Promise<T>) {
    if (transaction.current) throw new Error("另一项更改正在进行，请稍候。")
    if (!ready) throw new Error(loadError ?? "配置正在载入。")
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

  async function connect(profile: Profile, preferences: Preferences) {
    const next = await runtime.start(profile.content, preferences)
    setStatus(next)
  }

  async function disconnect() {
    setStatus(await runtime.stop())
  }

  async function applyProfile(next: AppData) {
    const profile = next.profiles.find(({ id }) => id === next.activeId)
    if (!status.running || (activeProfile && profile?.content === activeProfile.content)) {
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
        toast.error("恢复原配置失败", { description: messageOf(rollbackError) })
      }
      throw error
    }
  }

  async function importProfile(input: ProfileInput) {
    await exclusive("change", async () => {
      const url = input.source ? cleanProfileURL(input.source) : undefined
      if (url && data.profiles.some(({ source }) => source === url.href)) {
        throw new Error("这条订阅链接已经添加。")
      }
      const fetched = url ? await runtime.fetchProfile(url.href, input.ageSecretKey) : undefined
      const profile: Profile = {
        id: crypto.randomUUID(),
        name: input.name?.trim().slice(0, 96) || fetched?.name?.slice(0, 96) || url?.hostname || "本地配置",
        source: url?.href,
        content: fetched?.content ?? await prepareImportedProfile(input.content ?? "", input.ageSecretKey, input.encoding),
        updatedAt: Date.now(),
        userInfo: fetched?.userInfo,
        ageSecretKey: url ? input.ageSecretKey : undefined,
      }
      await save({ ...data, profiles: [...data.profiles, profile], activeId: data.activeId ?? profile.id })
      toast.success("已导入配置", { description: profile.name })
    })
  }

  async function refreshed(profile: Profile): Promise<Profile> {
    if (!profile.source) throw new Error("本地文件无需同步。")
    const result = await runtime.fetchProfile(profile.source, profile.ageSecretKey)
    return { ...profile, content: result.content, userInfo: result.userInfo, updatedAt: Date.now() }
  }

  async function refreshProfile(id: string) {
    await exclusive("change", async () => {
      const profile = data.profiles.find((item) => item.id === id)
      if (!profile) return
      const update = await refreshed(profile)
      await applyProfile({ ...data, profiles: data.profiles.map((item) => item.id === id ? update : item) })
      toast.success("订阅已同步", { description: profile.name })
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
        throw new Error(`已更新 ${updates.size} 项，${remote.length - updates.size} 项订阅同步失败。`)
      }
      toast.success(`已同步 ${updates.size} 项订阅`)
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
      toast.success("配置已删除")
    })
  }

  async function savePreferences(preferences: Preferences) {
    await exclusive("change", async () => {
      const previous = data.preferences
      const restart = status.running && status.platform === "macos" && preferences.mixedPort !== previous.mixedPort
      const changeRunningMode = status.running && preferences.mode !== previous.mode
      const changeSystemProxy = status.platform === "macos" && (status.running || status.systemProxy) &&
        preferences.systemProxy !== previous.systemProxy && preferences.systemProxy !== Boolean(status.systemProxy)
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
          toast.error("恢复代理设置失败", { description: messageOf(rollbackError) })
        }
        throw error
      }
      if (restart || changeRunningMode || changeSystemProxy) setStatus(await runtime.status().catch(() => status))
    })
  }

  return {
    data, status, ready, loadError, pending, activeProfile,
    start: () => exclusive("start", async () => {
      if (!activeProfile) throw new Error("请先导入一份配置。")
      await connect(activeProfile, data.preferences)
    }),
    stop: () => exclusive("stop", disconnect),
    setMode: (mode: Mode) => savePreferences({ ...data.preferences, mode }),
    savePreferences, importProfile, refreshProfile, refreshAll, selectProfile, deleteProfile,
  }
}
