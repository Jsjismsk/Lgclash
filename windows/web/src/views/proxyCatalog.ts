import type { ParsedProfile, ProxyEntry } from "@/runtime";
import { groupIconUrl } from "../../../../src/groupIcons.ts";

export type CatalogEntry = ProxyEntry & {
  hidden?: boolean;
  implicit?: boolean;
  pendingMembers?: boolean;
};

type ProfileCatalog = { proxies: Record<string, CatalogEntry>; nodes: string[] };

// Mihomo reports a GLOBAL selector even when the YAML never declared one.
// An explicit GLOBAL can be the user's only group and the target of MATCH.
export function visiblePolicyGroup(group: CatalogEntry, configured: ProfileCatalog, globalMode: boolean) {
  if (!group.all || group.hidden) return false;
  const declaration = configured.proxies[group.name];
  if (declaration?.hidden) return false;
  return group.name !== "GLOBAL" || globalMode || (!!declaration?.all && !declaration.implicit);
}

// Live snapshots replace membership and selection, but not all Mihomo builds
// include icon metadata. Match on group name, never list position.
export function policyIcon(group: CatalogEntry, configured: ProfileCatalog) {
  if (group.type === "catalog") return;
  return configured.proxies[group.name]?.icon ?? groupIconUrl(group.icon);
}

type NodeDefinition = NonNullable<ParsedProfile["proxies"]>[number];

type Selection = {
  filter?: string;
  "exclude-filter"?: string;
  "exclude-type"?: string;
};

type GroupDefinition = NonNullable<ParsedProfile["proxy-groups"]>[number] & Selection & {
  "include-all"?: boolean | string;
  "include-all-proxies"?: boolean | string;
  "include-all-providers"?: boolean | string;
  "empty-fallback"?: string;
  "use-position"?: Record<string, number>;
  hidden?: boolean | string;
};

type ProviderDefinition = Selection & { type?: string; payload?: NodeDefinition[] };

const distinct = (items: string[]) => [...new Set(items)];
const isEnabled = (value: unknown) => value === true || (typeof value === "string" && value.trim().toLowerCase() === "true");
const names = (value: unknown) => Array.isArray(value)
  ? value.filter((name): name is string => typeof name === "string" && name !== "")
  : [];

const builtins = [
  ["DIRECT", "Direct"], ["REJECT", "Reject"], ["REJECT-DROP", "RejectDrop"],
  ["COMPATIBLE", "Compatible"], ["PASS", "Pass"], ["PASS-RULE", "PassRule"],
] as const;

// Literal alternatives, anchors and case flags cover common country filters.
// Leave the kernel's full regex dialect to Mihomo, avoiding unbounded regex
// evaluation on the WebView thread and incorrect offline group membership.
function offlineMatcher(pattern: unknown) {
  if (typeof pattern !== "string" || !pattern.trim()) return undefined;
  const tests: ((name: string) => boolean)[] = [];
  for (const part of pattern.split("`")) {
    const folded = part.startsWith("(?i)");
    const alternatives = (folded ? part.slice(4) : part).split("|");
    for (const alternative of alternatives) {
      const start = alternative.startsWith("^");
      const end = alternative.endsWith("$");
      const literal = alternative.slice(+start, end ? -1 : undefined);
      if (/[.^$*+?()\[\]{}\\]/u.test(literal)) return null;
      const match = folded ? literal.toLowerCase() : literal;
      tests.push((name) => {
        const value = folded ? name.toLowerCase() : name;
        return start && end ? value === match : start ? value.startsWith(match) : end ? value.endsWith(match) : value.includes(match);
      });
    }
  }
  return (name: string) => tests.some((test) => test(name));
}

function selector(config: Selection, probes: Record<string, CatalogEntry>) {
  const include = offlineMatcher(config.filter);
  const exclude = offlineMatcher(config["exclude-filter"]);
  const excludedTypes = new Set((typeof config["exclude-type"] === "string" ? config["exclude-type"] : "")
    .split("|").map((type) => type.toLowerCase()).filter(Boolean));
  return {
    include: (name: string) => include?.(name) ?? include !== null,
    keep: (name: string) => !exclude?.(name) && !excludedTypes.has(probes[name]?.type.toLowerCase() ?? ""),
    deferred: include === null || exclude === null,
  };
}

function outboundNames(list: NodeDefinition[] | undefined, probes: Record<string, CatalogEntry>) {
  if (!Array.isArray(list)) return [];
  return list.flatMap((node) => {
    if (typeof node?.name !== "string" || !node.name) return [];
    probes[node.name] = { name: node.name, type: typeof node.type === "string" ? node.type : "" };
    return [node.name];
  });
}

export function getConfiguredProxies(config?: ParsedProfile): ProfileCatalog {
  const proxies: ProfileCatalog["proxies"] = Object.create(null);
  if (!config) return { proxies, nodes: [] };
  try {
    for (const [name, type] of builtins) proxies[name] = { name, type };
    const individual = outboundNames(config.proxies, proxies);
    const local = distinct(individual).sort();
    const providers = (config["proxy-providers"] ?? {}) as Record<string, ProviderDefinition>;
    const providerEntries = Object.entries(providers);
    const providerNodes = new Map<string, string[]>();
    const pendingProviders = new Set<string>();
    for (const [name, provider] of providerEntries) {
      if (!provider || typeof provider !== "object") continue;
      const output = outboundNames(provider.payload, proxies);
      const selection = selector(provider, proxies);
      if (provider.type !== "inline" || selection.deferred) pendingProviders.add(name);
      providerNodes.set(name, output.filter((node) => selection.include(node) && selection.keep(node)));
    }
    const groups = (Array.isArray(config["proxy-groups"]) ? config["proxy-groups"] : []) as GroupDefinition[];
    for (const group of groups) {
      if (typeof group?.name !== "string" || !group.name) continue;
      const { name } = group;
      const type = typeof group.type === "string" ? group.type : "";
      proxies[name] = { name, type, hidden: isEnabled(group.hidden), icon: groupIconUrl(group.icon) };
    }
    for (const group of groups) {
      if (typeof group?.name !== "string" || !group.name) continue;
      const all = isEnabled(group["include-all"]);
      const selection = selector(group, proxies);
      const explicit = names(group.proxies);
      const own = explicit.concat(all || isEnabled(group["include-all-proxies"]) ? local.filter(selection.include) : []);
      const uses = all || isEnabled(group["include-all-providers"]) ? [...providerNodes.keys()].sort() : names(group.use);
      const slots = Array.from({ length: own.length + 1 }, (): string[] => []);
      for (const provider of uses) {
        const index = group["use-position"]?.[provider];
        const position = own.length && typeof index === "number" && Number.isInteger(index)
          ? Math.max(0, Math.min(index, own.length)) : own.length;
        slots[position].push(...(providerNodes.get(provider) ?? []).filter(selection.include));
      }
      const members = distinct(slots.flatMap((items, index) => index === own.length
        ? items : [...items, own[index]])).filter(selection.keep);
      const pendingMembers = selection.deferred || uses.some((name) => !providerNodes.has(name) || pendingProviders.has(name));
      if (!members.length && !pendingMembers && typeof group["empty-fallback"] === "string" && group["empty-fallback"]) {
        members.push(group["empty-fallback"]);
      }
      proxies[group.name] = { ...proxies[group.name], all: members, pendingMembers };
    }
    if (!proxies.GLOBAL?.all) {
      const name = "GLOBAL";
      proxies[name] = { name, type: "Selector", implicit: true, all: distinct(["DIRECT", "REJECT", ...individual, ...groups
        .filter((group) => typeof group?.name === "string" && group.name !== name).map(({ name }) => name)]) };
    }
    return { proxies, nodes: distinct(individual.concat([...providerNodes.values()].flat())) };
  } catch {
    return { proxies: Object.create(null), nodes: [] };
  }
}
