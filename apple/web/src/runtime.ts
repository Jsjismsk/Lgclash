import { readRoles, type RoleColors } from "../../../src/theme/palette"
import { migrateBackground } from "../../../src/theme/backgroundCatalog"
import { isMap, isSeq, parseDocument, type Document, YAMLMap } from "yaml"
import appPackage from "../../../package.json"
import { profileValues } from "@/subscription"
import type { BackgroundID } from "@/effects/backgrounds"
import type { GraphicsAcceleration } from "@/effects/graphics"
import { translateCurrent, type Language } from "@/i18n"
import { localizeError } from "@/i18n/errors"
import { defaultCursorEffect, type CursorEffect } from "@/effects/cursors/catalog"
import { defaultColors } from "@/effects/palette/theme"
import type { AppFont } from "@/fonts"
import type { ProfileOverrides } from "@/profileOverrides"

export const appVersion = appPackage.version

export type Mode = "rule" | "global" | "direct"

export interface RuntimeStatus {
  platform: "macos" | "ios" | "web"
  running: boolean
  mixedPort?: number
  systemProxy?: boolean
  tun?: boolean
  tunService?: "missing" | "ready" | "repair" | "approval"
  tunConflict?: boolean
  routeWarning?: string
  version: string
  error?: string
  mode?: Mode
  stoppedBy?: "time" | "volume"
  startedAt?: number
}

export interface Profile {
  pinned?: boolean
  favoriteNodes?: string[]
  failoverGroup?: string
  id: string
  name: string
  source?: string
  content: string
  updatedAt: number
  userInfo?: string
  ageSecretKey?: string
  overrides?: ProfileOverrides
  effectiveConfig?: string
}

export interface ProfileInput {
  name?: string
  source?: string
  content?: string
  encoding?: "base64"
  ageSecretKey?: string
}

export interface Preferences {
  automaticUpdates: boolean
  mode: Mode
  mixedPort: number
  systemProxy: boolean
  tun: boolean
  localOnlyConfirmed?: boolean
  appearance: "system" | "light" | "dark"
  graphicsAcceleration: GraphicsAcceleration
  language: Language
  font: AppFont
  background: BackgroundID
  cursor: CursorEffect
  glassTransparency: number
  colors: string[]
  roles: RoleColors
}

export interface AppData {
  profiles: Profile[]
  activeId: string | null
  preferences: Preferences
}

export interface ProxyEntry {
  name: string
  type: string
  now?: string
  all?: string[]
  history?: { delay: number }[]
  udp?: boolean
  "dialer-proxy"?: string
}

export interface Connection {
  id: string
  metadata: {
    host?: string
    destinationIP?: string
    destinationPort?: string | number
    network?: string
    type?: string
    sourceIP?: string
    sourcePort?: string | number
    remoteDestination?: string
    process?: string
    dnsMode?: string
  }
  upload: number
  download: number
  start: string
  chains?: string[]
  rule?: string
  rulePayload?: string
}

export interface ConnectionSnapshot {
  connections: Connection[] | null
  uploadTotal: number
  downloadTotal: number
}

export interface Rule {
  type: string
  payload: string
  proxy: string
}

export interface LogEntry {
  time: number
  level: string
  message: string
}

export interface ParsedProfile {
  proxies?: { name: string; type?: string; "dialer-proxy"?:string }[]
  "proxy-groups"?: { name: string; type?: string; proxies?: string[]; use?: string[] }[]
  "proxy-providers"?: Record<string, unknown>
  rules?: string[]
}

export const defaultPreferences: Preferences = {
  automaticUpdates: true,
  mode: "rule",
  mixedPort: 7897,
  systemProxy: false,
  tun: false,
  appearance: "system",
  graphicsAcceleration: "auto",
  language: "zh-CN",
  font: "system",
  background: "SoftAurora",
  cursor: defaultCursorEffect,
  glassTransparency: 62,
  colors: defaultColors,
  roles:readRoles(undefined,defaultColors),
}

const webDataKey = "lgclash.apple.data.v1"
const maxProfileBytes = 4 * 1024 * 1024

type MessageHandler = { postMessage: (message: Record<string, unknown>) => Promise<unknown> }

function handler() {
  return (window as Window & { webkit?: { messageHandlers?: { lgclash?: MessageHandler } } })
    .webkit?.messageHandlers?.lgclash
}

async function invoke<T>(action: string, args: Record<string, unknown> = {}): Promise<T> {
  const bridge = handler()
  if (!bridge) {
    throw new Error(translateCurrent("请在 Lgclash 应用中使用此功能。", "Open Lgclash to use this feature."))
  }
  try {
    return (await bridge.postMessage({ action, ...args })) as T
  } catch (error) {
    throw new Error(messageOf(error))
  }
}

export function messageOf(error: unknown): string {
  if (typeof error === "string" && error.trim()) return localizeError(error)
  if (error instanceof Error && error.message) return localizeError(error.message)
  return translateCurrent("操作失败，请重试。", "The operation failed. Try again.")
}

export function parseProfile(content: string): ParsedProfile {
  const parsed = parseDocument(content, { prettyErrors: false, merge: true })
  if (parsed.errors.length || !isMap(parsed.contents)) throw new Error(translateCurrent("配置需要采用 Clash YAML 或 JSON 格式。", "The profile must be in Clash YAML or JSON format."))
  return profileValues(parsed) as ParsedProfile
}

export function prepareProfile(content: string): string {
  const config = content.trimStart().replace(/^\uFEFF/, "")
  if (new TextEncoder().encode(config).byteLength > maxProfileBytes) {
    throw new Error(translateCurrent("配置文件大小上限为 4 MiB。", "Profile files must be 4 MiB or smaller."))
  }

  const document: Document = parseDocument(config, { prettyErrors: false, merge: true })
  if (document.errors.length || (!isMap(document.contents) && !isSeq(document.contents))) {
    throw new Error(translateCurrent("配置需要采用 Clash YAML 或 JSON 格式。", "The profile must be in Clash YAML or JSON format."))
  }
  let raw: ParsedProfile | NonNullable<ParsedProfile["proxies"]>
  try {
    raw = profileValues(document)
  } catch {
    throw new Error(translateCurrent("无法解析配置中的 YAML 引用。", "Could not resolve the YAML aliases in the profile."))
  }

  if (Array.isArray(raw)) {
    const root = new YAMLMap(document.schema)
    root.set("proxies", document.contents)
    document.contents = root
    raw = { proxies: raw }
  }
  const proxies = raw.proxies ?? []
  const groups = raw["proxy-groups"] ?? []
  const rules = raw.rules ?? []
  const providers = raw["proxy-providers"] ?? {}
  const isNamedEntry = (item: unknown): boolean =>
    typeof item === "object" && item !== null && "name" in item && typeof item.name === "string" && item.name.trim().length > 0

  if (!Array.isArray(proxies) || !proxies.every(isNamedEntry) ||
      !Array.isArray(groups) || !groups.every(isNamedEntry) ||
      !Array.isArray(rules) || !rules.every((rule) => typeof rule === "string") ||
      typeof providers !== "object" || Array.isArray(providers)) {
    throw new Error(translateCurrent("请检查节点、策略组、代理提供者和规则的格式。", "Check the format of the proxies, groups, providers, and rules."))
  }

  const providerNames = Object.keys(providers)
  if (!proxies.length && !groups.length && !rules.length && !providerNames.length) {
    throw new Error(translateCurrent("配置中没有节点、代理提供者、策略组或分流规则。", "The profile contains no proxies, providers, groups, or routing rules."))
  }

  if (isMap(document.contents) && (rules.length > 0 || groups.length > 0)) return config

  const selectorName = ["PROXY", "代理选择", "Lgclash", ...proxies.map((_, index) => `Lgclash ${index + 1}`)]
    .find((name) => !proxies.some((proxy) => proxy.name === name))!
  document.set("proxy-groups", [{
    name: selectorName,
    type: "select",
    ...(proxies.length > 0 ? { proxies: proxies.map((proxy) => proxy.name) } : {}),
    ...(providerNames.length > 0 ? { use: providerNames } : {}),
  }])
  document.set("rules", [`MATCH,${selectorName}`])
  return document.toString({ lineWidth: 0 })
}

export async function prepareImportedProfile(content: string, ageSecretKey?: string, encoding?: "base64"): Promise<string> {
  if (!handler()) return prepareProfile(content)
  const result = await invoke<{ content: string }>("normalizeProfile", {
    content,
    ...(encoding ? { encoding } : {}),
    ...(ageSecretKey ? { ageSecretKey } : {}),
  })
  return result.content
}

export function cleanProfileURL(source: string): URL {
  let url: URL
  try {
    url = new URL(source.trim())
  } catch {
    throw new Error(translateCurrent("请输入有效的 HTTPS 订阅链接。", "Enter a valid HTTPS subscription URL."))
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port === "0") {
    throw new Error(translateCurrent("请输入有效的 HTTPS 订阅链接。", "Enter a valid HTTPS subscription URL."))
  }
  url.hash = ""
  return url
}

export interface AppUpdate {
  currentVersion: string
  latestVersion: string
  available: boolean
  ready: boolean
  assetSize?: number
}

export const runtime = {
  sessionLimits: (query: object) => invoke<import("../../../src/SessionLimits").LimitState>("sessionLimits", {query}),
  trafficWindow: (query: object) => invoke<import("../../../src/timeline").WindowData>("trafficWindow", { query }),
  inspectRules: <T>(query: object) => invoke<T>("inspectRules", { query }),
  sharing: (operation: string, address: string, port: number) =>
    invoke<import("../../../src/routing/model").SharingState>("sharing", { operation, address, port }),
  runtimeProfile: () => invoke<import("../../../src/experience/RuntimeProfile").RunningDocument>("runtimeProfile"),
  dragWindow: (x: number, y: number) => invoke<void>("dragWindow",{x,y}),
  checkUpdate: (): Promise<AppUpdate> => invoke("checkUpdate"),
  downloadUpdate: (version: string): Promise<AppUpdate> => invoke("downloadUpdate", { version }),
  openUpdate: (version: string): Promise<{ launched: boolean }> => invoke("openUpdate", { version }),
  status: (): Promise<RuntimeStatus> => handler()
    ? invoke("status")
    : Promise.resolve({ platform: "web", running: false, version: appVersion }),

  async loadData(): Promise<AppData | null> {
    const saved = handler()
      ? await invoke<AppData | null>("loadData")
      : JSON.parse(localStorage.getItem(webDataKey) ?? "null") as AppData | null
    if (!saved) return null

    // Leave retired dashboard choices and uploaded images out of future saves.
    const preferences: Preferences & { dashboardArt?: unknown; artImages?: unknown; visualEffects?: unknown } = { ...saved.preferences }
    preferences.background=migrateBackground(preferences.background)
    delete preferences.dashboardArt
    delete preferences.artImages
    delete preferences.visualEffects
    return { ...saved, preferences }
  },

  savePreferences: (preferences: Preferences) => invoke<void>("savePreferences", { preferences }),

  async saveData(data: AppData): Promise<void> {
    if (handler()) {
      await invoke("saveData", { data })
    } else {
      localStorage.setItem(webDataKey, JSON.stringify(data))
    }
  },

  async previewOverrides(content: string, overrides: ProfileOverrides): Promise<string> {
    if (!overrides.enabled) return content
    const result = await invoke<{ content: string }>("previewProfile", { content, overrides })
    return result.content
  },
  fetchProfile: (url: string, ageSecretKey?: string): Promise<{ name: string; content: string; userInfo?: string }> =>
    invoke("fetchProfile", { url, ...(ageSecretKey ? { ageSecretKey } : {}) }),
  manageTunService: (remove: boolean): Promise<RuntimeStatus> =>
    invoke(remove ? "removeTunService" : "installTunService"),
  openTunSettings: (): Promise<void> => invoke("openTunSettings"),
  start: (config: string, preferences: Preferences, profileId: string, failoverGroup?: string): Promise<RuntimeStatus> =>
    invoke("start", {
      config,
      profileId,
      ...(failoverGroup ? { failoverGroup } : {}),
      mode: preferences.mode,
      mixedPort: preferences.mixedPort,
      systemProxy: preferences.systemProxy,
      tun: preferences.tun,
    }),
  stop: (): Promise<RuntimeStatus> => invoke("stop"),
  setMode: (mode: Mode): Promise<void> => invoke("setMode", { mode }),
  setSystemProxy: (enabled: boolean): Promise<void> => invoke("setSystemProxy", { enabled }),
  proxies: (): Promise<{ proxies: Record<string, ProxyEntry> }> => invoke("proxies"),
  setFailoverGroup: (group: string): Promise<void> => invoke("setFailoverGroup", { group }),
  savedSelections: (profileId: string): Promise<{ selections: Record<string, string> }> => invoke("savedSelections", { profileId }),
  selectProxy: (group: string, name: string, profileId?: string): Promise<void> =>
    invoke("selectProxy", { group, name, ...(profileId ? { profileId } : {}) }),
  testProxy: (name: string, profileId?: string): Promise<{ delay: number }> =>
    invoke("testProxy", profileId ? { name, profileId } : { name }),
  connections: (): Promise<ConnectionSnapshot> => invoke("connections"),
  closeConnection: (id?: string): Promise<void> => invoke("closeConnection", id ? { id } : {}),
  logs: (): Promise<LogEntry[]> => invoke("logs"),
  rules: (): Promise<{ rules: Rule[] }> => invoke("rules"),
}
