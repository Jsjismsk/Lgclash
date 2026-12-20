export type Translate = (zh: string, en: string) => string
export type RuleSource = {
  name: string
  url: string
  behavior: "classical" | "domain" | "ipcidr"
  format: "yaml" | "text" | "mrs"
  target: string
  payload: string
  interval: number
  noResolve: boolean
}

export type RouteEdits = { ruleSources: RuleSource[]; chain: string[] }
export type Catalog = { nodes: string[]; targets: string[]; sources: string[] }
export type SharePeer = {ip:string;active:number;seen:number;blocked:boolean}
export type SharingState = { peers?: SharePeer[]; addresses: string[]; address?: string; username?: string; password?: string; port?: number }

export function routeCatalog(config: {
  proxies?: {name: string; type?: string; "dialer-proxy"?: string}[]
  "proxy-groups"?: {name: string}[]
  "rule-providers"?: Record<string, unknown>
}): Catalog {
  const special = new Set(["direct","reject","reject-drop","pass","pass-rule","dns","compatible","rematch"])
  return {
    nodes: (config.proxies ?? []).filter(p => p.name && p.type && !special.has(p.type.toLowerCase()) && !p["dialer-proxy"]).map(p => p.name),
    targets: ["DIRECT","REJECT", ...(config["proxy-groups"] ?? []).map(g => g.name)],
    sources: Object.keys(config["rule-providers"] ?? {}).sort(),
  }
}

export function move<T>(list: T[], from: number, to: number): T[] {
  if (from < 0 || to < 0 || from === to || from >= list.length || to >= list.length) return list
  const copy = list.slice()
  copy.splice(to, 0, copy.splice(from, 1)[0])
  return copy
}

export function newSource(name = ""): RuleSource {
  return { name, url: "", behavior: "classical", format: "yaml", interval: 86400, target: name ? "" : "REJECT", payload: "", noResolve: false }
}

export function invalidRoutes({chain,ruleSources}: RouteEdits, catalog: Catalog, t: Translate) {
  if (chain.length === 1) return t("再添加一个出口节点，或清空代理链。", "Add an exit or clear the chain.")
  if (chain.length > 8 || new Set(chain).size !== chain.length || chain.some(n => !catalog.nodes.includes(n)))
    return t("代理链含失效或重复的节点。", "Remove unavailable or duplicate hops.")
  const names = new Set<string>()
  for (const [i,s] of ruleSources.entries()) {
    const issue = (zh: string, en: string) => t("规则集 " + (i+1) + " · " + zh,"Set " + (i+1) + " · " + en)
    if (!s.name.trim() || /[,\n\r]/.test(s.name) || s.name !== s.name.trim() || names.has(s.name))
      return issue("请填写唯一名称，不能包含逗号或首尾空格。", "Use a unique name without commas or surrounding spaces.")
    names.add(s.name)
    if (!s.target && !catalog.sources.includes(s.name)) return issue("新规则集需要指定策略。", "Select a policy for the new set.")
    if (!s.url && !s.payload.trim()) return issue("请填写 HTTPS 地址或内联内容。", "Provide an HTTPS address or inline rules.")
    if (s.url) {
      try {
        const url = new URL(s.url)
        if (url.protocol !== "https:" || !url.hostname || url.username || url.password || url.hash || /\s/.test(s.url)) throw Error()
      } catch { return issue("请使用不含账号和密码的 HTTPS 地址。", "Use HTTPS without embedded credentials.") }
      if (!Number.isInteger(s.interval) || s.interval < 60 || s.interval > 2592000)
        return issue("更新间隔应为 60 至 2592000 秒。", "The interval must be 60–2592000 seconds.")
      if (s.format==="mrs" && s.behavior==="classical") return issue("MRS 仅支持域名或 IP 网段。","MRS only supports domains or IP ranges.")
    }
  }
  return ""
}
