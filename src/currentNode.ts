type Mode = "rule" | "global" | "direct";
type Group = { name: string; hidden?: unknown; implicit?: boolean };
type Entry = { type: string; now?: string; all?: string[] };
type MobileGroup = Group & { type: string; selected: string; options: string[]; types?: Record<string, string> };
type Translate = (zh: string, en: string) => string;

export type NodeSelection = { name?: string; balanced?: boolean } | undefined;

export function sameNode(a: NodeSelection, b: NodeSelection) {
  return a?.name === b?.name && a?.balanced === b?.balanced;
}

// A rule profile can have many simultaneous egresses. Show the default route,
// not whichever connection happened to be sampled most recently.
export function defaultTarget(rules: readonly string[] = [], groups: readonly Group[] = []) {
  for (const rule of rules) {
    if (typeof rule !== "string") continue;
    const comma = rule.indexOf(",");
    if (comma < 0) continue;
    const kind = rule.slice(0, comma).trim().toUpperCase();
    if (kind === "MATCH" || kind === "FINAL") {
      const target = rule.slice(comma + 1).split(",", 1)[0].trim();
      if (target) return target;
    }
  }
  return groups.find((group) => group?.name && !group.implicit && group.hidden !== true && group.hidden !== "true")?.name ?? "GLOBAL";
}

const isGroup = (type: string) => ["selector", "select", "urltest", "fallback", "loadbalance", "relay"]
  .includes(type.toLowerCase().replace(/-/g, ""));

function resolve(target: string, entry: (name: string) => Entry | undefined): NodeSelection {
  const seen = new Set<string>();
  let name = target;
  while (name && !seen.has(name)) {
    if (name === "COMPATIBLE" || name === "PASS" || name === "PASS-RULE") return undefined;
    if (name === "DIRECT" || name === "REJECT" || name === "REJECT-DROP") return { name };
    seen.add(name);
    const member = entry(name);
    if (!member) return undefined;
    if (member.type.toLowerCase().replace(/-/g, "") === "loadbalance") return { balanced: true };
    if (!member.all && !isGroup(member.type)) return { name };
    if (!member.now) return undefined;
    name = member.now;
  }
  return undefined;
}

export function desktopNode(target: string, proxies: Record<string, Entry>) {
  let parent: Entry | undefined;
  return resolve(target, name => {
    // Standalone Mihomo may include a remote provider member only in a
    // group's live selection and membership, without a separate proxy entry.
    if (!Object.prototype.hasOwnProperty.call(proxies, name)) {
      return parent?.all?.includes(name) ? { type: "" } : undefined;
    }
    parent = proxies[name];
    return parent;
  });
}

export function mobileNode(mode: Mode, groups: readonly MobileGroup[], target?: string) {
  if (mode === "direct") return { name: "DIRECT" };
  const byName = new Map(groups.map(group => [group.name, group]));
  let parent: MobileGroup | undefined;
  return resolve(mode === "global" ? "GLOBAL" : target || defaultTarget([], groups), name => {
    const group = byName.get(name);
    if (!group) {
      // A hidden group is not a leaf. Never present its name as the endpoint.
      const type = parent?.types && Object.prototype.hasOwnProperty.call(parent.types, name) ? parent.types[name] : "";
      if (!parent || !parent.options.includes(name) || isGroup(type)) return undefined;
      return { type };
    }
    parent = group;
    return { type: group.type, now: group.selected, all: group.options };
  });
}

export function nodeLabel(selection: NodeSelection, t: Translate) {
  if (selection?.balanced) return t("负载均衡", "Load balancing");
  if (!selection?.name) return t("暂无可用节点", "No node available");
  if (selection.name === "DIRECT") return t("直连", "Direct");
  if (selection.name === "REJECT" || selection.name === "REJECT-DROP") return t("拒绝连接", "Reject");
  return selection.name;
}

export function scrollPlan(contentWidth: number, availableWidth: number) {
  const distance = contentWidth - availableWidth;
  if (availableWidth <= 0 || !(distance > 0.5)) return;
  // Hold both ends and keep the same reading speed for different node names.
  const duration = Math.max(900, Math.round(distance * 1000 / 32)) + 1200;
  return { distance, duration, hold: 600 / duration };
}
