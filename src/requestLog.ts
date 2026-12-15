import { measure, type Sample } from "@/connectionRates";
import { t } from "@/locale";
import { useEffect, useMemo, useState } from "react";
import { android, request, type RequestKind } from "@/proxy";

export type RequestEntry = {
  id: string;
  time: number;
  host: string;
  status: string;
  uid?: number;
  ownerPending?: boolean;
  ownerReason?: OwnerReason;
  app?: RequestApp;
  network?: string;
  source?: string;
  destination?: string;
  destinationPort?: number;
  remoteDestination?: string;
  rule?: string;
  ruleDetail?: string;
  ruleIndex?: number;
  chains?: string[];
  sample?: Sample;
  upload?: number;
  download?: number;
  duration?: number;
  attemptDuration?: number;
  failureKind?: string;
  failureMessage?: string;
  endReason?: string;
  endMessage?: string;
  queryType?: string;
  initiator?: "app" | "rule" | "direct";
  answers?: string[];
  fakeIp?: string;
  lookup?: "pending" | "resolved" | "empty" | "failed" | "timeout";
  aliases?: string[];
};

type RequestApp = { name: string; packageName: string; icon?: string };
type OwnerReason = "system" | "shared" | "unavailable";
type Owner = RequestApp | { reason: OwnerReason };

type Update = {
  running: boolean;
  revision: number;
  normalCount: number;
  dnsCount: number;
  items?: RequestEntry[];
};

type Snapshot = Update & { kind: RequestKind; items: RequestEntry[] };

function hasPending(item: RequestEntry) {
  return item.lookup === "pending" || !!item.ownerPending;
}

// Keep a paused list's order, revision and counters. Complete only work that
// started with these exact requests, never a later query for the same name.
function finishPending(snapshot: Snapshot, incoming: RequestEntry[]) {
  const latest = new Map(incoming.map(item => [item.id, item]));
  let changed = false;
  const items = snapshot.items.map(item => {
    if (!hasPending(item)) return item;
    const next = latest.get(item.id);
    const lookedUp = item.lookup === "pending" && next?.lookup !== "pending";
    const attributed = item.ownerPending && !next?.ownerPending;
    if (!lookedUp && !attributed) return item;
    changed = true;
    // Evicted entries have no more updates. Stop waiting for their results.
    const updated = { ...item };
    if (lookedUp) {
      updated.lookup = next?.lookup;
      if (next) {
        updated.answers = next.answers;
        updated.aliases = next.aliases;
      }
    }
    if (attributed) {
      updated.ownerPending = false;
      updated.uid = next?.uid;
    }
    return updated;
  });
  return changed ? { ...snapshot, items } : snapshot;
}

// Keep one UID batch in flight, even if new rows arrive during icon decoding.
// Only an actual session stop or leaving this view discards a pending result.
function useRequestApps(snapshot?: Snapshot) {
  const [cache, setCache] = useState(() => new Map<number, Owner>());
  const [batch, setBatch] = useState<number[]>();
  const running = !!snapshot?.running;
  useEffect(() => {
    if (!running) {
      if (batch) setBatch(undefined);
      if (cache.size) setCache(new Map());
      return;
    }
    if (batch || !android) return;
    const missing = new Set<number>();
    for (const { uid } of snapshot?.items ?? []) {
      if (uid && !cache.has(uid)) missing.add(uid);
      if (missing.size === 32) break;
    }
    if (missing.size) setBatch([...missing]);
  }, [running, snapshot?.items, cache, batch]);

  useEffect(() => {
    if (!running || !batch) return;
    let stale = false;
    let retry: number;
    void request<{ apps: Record<number, Owner> }>({ action: "requestApps", uids: batch })
      .then(({ apps }) => {
        if (stale) return;
        if (!apps) throw new Error();
        setCache(old => {
          const next = new Map(old);
          for (const uid of batch) next.set(uid, apps[uid] ?? { reason: "unavailable" });
          // The two in-memory lists contain at most 600 distinct owners.
          while (next.size > 600) next.delete(next.keys().next().value!);
          return next;
        });
        setBatch(undefined);
      }).catch(() => {
        // A bridge failure says nothing about these UIDs. Recompute the batch
        // from the entries still visible after a short delay.
        if (!stale) retry = window.setTimeout(() => setBatch(undefined), 2000);
      });
    return () => { stale = true; clearTimeout(retry); };
  }, [running, batch]);

  return useMemo(() => snapshot && ({
    ...snapshot,
    items: snapshot.items.map(item => {
      const owner = item.uid && cache.get(item.uid);
      if (!owner) return item;
      return "reason" in owner ? { ...item, ownerReason: owner.reason } : { ...item, app: owner };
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
  const polling = !held || (snapshot?.kind === kind && snapshot.items.some(hasPending));

  useEffect(() => {
    if (!android || !polling || clearing) return;
    let disposed = false;
    let pending = false;
    let revision = 0;
    let activeRows: RequestEntry[] = [];
    let samples = new Map<string, Sample>();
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
        // Native snapshots omit unchanged rows. Still sample active counters
        // on an idle tick so an old nonzero transfer rate decays to zero.
        if (!next.running || held || kind !== "normal") activeRows = [];
        else if (next.items) activeRows = next.items.filter(item => item.status === "active");
        const rates = new Map<string, Sample>();
        const now = performance.now();
        let rateChanged = false;
        for (const row of activeRows) {
          const prior = samples.get(row.id);
          const sample = measure(now, row.download ?? 0, row.upload ?? 0, prior, String(row.time));
          rates.set(row.id, sample);
          if (sample.downloadRate !== prior?.downloadRate || sample.uploadRate !== prior?.uploadRate) rateChanged = true;
        }
        samples = rates;
        setSnapshot(old => {
          if (held && old?.kind === kind && next.running) {
            return next.items ? finishPending(old, next.items) : old;
          }
          if (!rateChanged && old?.kind === kind && old.revision === next.revision && old.running === next.running) return old;
          let items = next.items ?? (old?.kind === kind ? old.items : []);
          if (rates.size) {
            items = items.map(item => {
              const sample = rates.get(item.id);
              return sample ? { ...item, sample } : item;
            });
          }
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
