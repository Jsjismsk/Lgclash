import type { RouteEdits } from "../../../src/routing/model"
import type { Profile } from "@/runtime"

export type OverrideFlag = "profile" | "on" | "off"

export interface ProfileOverrides extends RouteEdits {
  enabled: boolean
  ipv6: OverrideFlag
  concurrent: OverrideFlag
  sniffer: OverrideFlag
  mtu: number
  dnsEnabled: OverrideFlag
  dnsIpv6: OverrideFlag
  dnsUseHosts: OverrideFlag
  dnsUseSystemHosts: OverrideFlag
  dnsRespectRules: OverrideFlag
  dnsPreferH3: OverrideFlag
  dnsMode: "profile" | "normal" | "fake-ip" | "redir-host"
  dnsCacheAlgorithm: "profile" | "lru" | "arc"
  fakeIpFilterMode: "profile" | "blacklist" | "whitelist" | "rule"
  fakeIpFilter: string
  defaultNameserver: string
  nameserver: string
  fallback: string
  proxyServerNameserver: string
  directNameserver: string
  prependRules: string
  yaml: string
}

export const emptyOverrides: ProfileOverrides = {
  enabled: false, chain: [], ruleSources: [],
  ipv6: "profile",
  concurrent: "profile",
  sniffer: "profile",
  mtu: 0,
  dnsEnabled: "profile",
  dnsIpv6: "profile",
  dnsUseHosts: "profile",
  dnsUseSystemHosts: "profile",
  dnsRespectRules: "profile",
  dnsPreferH3: "profile",
  dnsMode: "profile",
  dnsCacheAlgorithm: "profile",
  fakeIpFilterMode: "profile",
  fakeIpFilter: "",
  defaultNameserver: "",
  nameserver: "",
  fallback: "",
  proxyServerNameserver: "",
  directNameserver: "",
  prependRules: "",
  yaml: "",
}

export function effectiveContent(profile: Profile): string {
  return profile.overrides?.enabled ? profile.effectiveConfig ?? profile.content : profile.content
}
