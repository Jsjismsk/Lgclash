/** A view of one policy group. Sorting and shortlisting never change the policy. */
export type NodeView = "source" | "latency" | "favorites" | "failed";
type Translate = (chinese: string, english: string) => string;

export function nodeViews(t: Translate): [NodeView, string][] {
  return [
    ["source", t("原序", "Original")],
    ["latency", t("延迟", "Latency")],
    ["favorites", t("收藏", "Favorites")],
    ["failed", t("失败", "Failed")],
  ];
}

const special = new Set([
  "direct", "reject", "rejectdrop", "rejectnodrop", "compatible", "pass", "passrule", "dns", "rematch",
  "select", "selector", "fallback", "urltest", "loadbalance", "relay", "catalog",
]);

function normalize(type: string) {
  return type.replace(/[-_]/g, "").toLowerCase();
}

// A policy, a missing provider entry or a direct route must never be chosen
// as the fastest proxy, even when the core reports a positive delay.
export function isProxyEndpoint(name: string, type: string | undefined) {
  return !!type && !special.has(normalize(type)) && !special.has(normalize(name));
}

export function groupResults(
  names: readonly string[], typeOf: (name: string) => string | undefined,
  delays: ReadonlyMap<string, number>, favorites: ReadonlySet<string>, view: NodeView,
) {
  const rows: string[] = [];
  const successful: string[] = [];
  const failures: string[] = [];
  const unmeasured: string[] = [];
  let favoriteCount = 0;
  let fastest: string | undefined;
  for (const name of names) {
    const favorite = favorites.has(name);
    if (favorite) favoriteCount++;
    const ms = delays.get(name);
    const endpoint = isProxyEndpoint(name, typeOf(name));
    if (endpoint && ms != null && Number.isFinite(ms) && (view !== "favorites" || favorite)) {
      if (ms > 0) {
        successful.push(name);
        if (!fastest || ms < delays.get(fastest)!) fastest = name;
      } else failures.push(name);
    } else unmeasured.push(name);
    if (view === "source" || (view === "favorites" && favorite)) rows.push(name);
  }
  if (view === "latency") {
    successful.sort((a, b) => delays.get(a)! - delays.get(b)!);
  }
  return {
    rows: view === "latency" ? successful.concat(unmeasured, failures) : view === "failed" ? failures : rows,
    failures, favoriteCount, reachable: successful.length,
    fastest: view === "failed" ? undefined : fastest,
  };
}
