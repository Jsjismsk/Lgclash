import { t } from "@/locale";
import { useEffect, useMemo, useState } from "react";
import { android, request, type RequestKind } from "@/proxy";

export type RequestEntry = {
  id: string;
  time: number;
  host: string;
  status: string;
  uid?: number;
  app?: RequestApp;
  network?: string;
  source?: string;
  destination?: string;
  rule?: string;
  chains?: string[];
  upload?: number;
  download?: number;
  duration?: number;
  queryType?: string;
  answers?: string[];
  fakeIp?: string;
  lookup?: "pending" | "resolved" | "empty" | "failed";
  aliases?: string[];
};

type RequestApp = { name: string; packageName: string; icon?: string };

type Update = {
  running: boolean;
  revision: number;
  normalCount: number;
  dnsCount: number;
  items?: RequestEntry[];
};

type Snapshot = Update & { kind: RequestKind; items: RequestEntry[] };

// A paused list keeps its original order and revision. Resuming must fetch
// rows that arrived while we were only following outstanding DNS lookups.
function finishLookups(snapshot: Snapshot, incoming: RequestEntry[]) {
  const latest = new Map(incoming.map(item => [item.id, item]));
  let changed = false;
  const items = snapshot.items.map(item => {
    if (item.lookup !== "pending") return item;
    const next = latest.get(item.id);
    if (next?.lookup === "pending") return item;
    changed = true;
    // Evicted entries have no final result available from the core.
    return next
      ? { ...item, lookup: next.lookup, answers: next.answers, aliases: next.aliases }
      : { ...item, lookup: undefined };
  });
  return changed ? { ...snapshot, items } : snapshot;
}

// Keep icons out of the 650 ms polling response. Resolve each distinct UID
// once per view, including negative lookups for shared or invisible packages.
function useRequestApps(snapshot?: Snapshot) {
  const [cache, setCache] = useState(() => new Map<number, RequestApp | null>());
  const running = !!snapshot?.running;
  const batch = useMemo(() => {
    const missing = new Set<number>();
    for (const { uid } of snapshot?.items ?? []) {
      if (uid && !cache.has(uid)) missing.add(uid);
      if (missing.size === 32) break;
    }
    return [...missing].sort((a, b) => a - b).join(",");
  }, [snapshot?.items, cache]);

  useEffect(() => {
    if (!running) {
      setCache(old => old.size ? new Map() : old);
      return;
    }
    if (!batch || !android) return;
    let stale = false;
    const uids = batch.split(",").map(Number);
    void request<{ apps: Record<number, RequestApp> }>({ action: "requestApps", uids })
      .catch(() => null)
      .then(result => {
        if (stale) return;
        setCache(old => {
          const next = new Map(old);
          for (const uid of uids) next.set(uid, result?.apps?.[uid] ?? null);
          // The two in-memory lists contain at most 600 distinct owners.
          while (next.size > 600) next.delete(next.keys().next().value!);
          return next;
        });
      });
    return () => { stale = true; };
  }, [running, batch]);

  return useMemo(() => snapshot && ({
    ...snapshot,
    items: snapshot.items.map(item => {
      const app = item.uid && cache.get(item.uid);
      return app ? { ...item, app } : item;
    }),
  }), [snapshot, cache]);
}

// Each read loop starts with a full snapshot. Subsequent replies can contain
// just the counts and revision, without crossing JNI with the same rows again.
export function useRequestLog(kind: RequestKind, held: boolean) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [problem, setProblem] = useState("");
  const [clearing, setClearing] = useState(false);
  const [retry, setRetry] = useState(0);
  const polling = !held || (kind === "dns" && snapshot?.kind === kind && snapshot.items.some(item => item.lookup === "pending"));

  useEffect(() => {
    if (!android || !polling || clearing) return;
    let disposed = false;
    let pending = false;
    let revision = 0;
    let timer: number;

    async function poll() {
      if (disposed || pending || document.hidden) return;
      pending = true;
      let delay = 2000;
      try {
        const next = await request<Update>({ action: "requestLog", kind, revision });
        if (disposed) return;
        if (next.running && !revision && !next.items) throw new Error();
        revision = next.revision;
        setSnapshot(old => {
          if (held && old?.kind === kind && next.running) {
            return next.items ? finishLookups(old, next.items) : old;
          }
          if (old?.kind === kind && old.revision === next.revision && old.running === next.running) return old;
          const items = next.items ?? (old?.kind === kind ? old.items : []);
          return { ...next, kind, items: next.running ? items : [] };
        });
        setProblem("");
        if (next.running) delay = 650;
      } catch {
        if (!disposed) setProblem(t("读取请求失败", "Could not load requests"));
      } finally {
        pending = false;
        if (!disposed && !document.hidden) timer = window.setTimeout(poll, delay);
      }
    }
    function visibility() {
      clearTimeout(timer);
      if (!document.hidden) void poll();
    }
    document.addEventListener("visibilitychange", visibility);
    void poll();
    return () => {
      disposed = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [kind, held, polling, clearing, retry]);

  async function clear() {
    if (clearing) return;
    setClearing(true);
    try {
      await request({ action: "clearRequestLog", kind });
      setSnapshot(old => old?.kind === kind ? {
        ...old, revision: 0, items: [], [kind === "dns" ? "dnsCount" : "normalCount"]: 0,
      } : old);
      setProblem("");
      return true;
    } catch {
      return false;
    } finally {
      setClearing(false);
    }
  }

  const attributed = useRequestApps(snapshot);
  return {
    snapshot: attributed?.kind === kind ? attributed : undefined, problem, clear, clearing,
    reload: () => setRetry(n => n + 1),
  };
}
