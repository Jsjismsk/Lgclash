import type { ProxyEntry } from "@/runtime";

type Batch = { total: number; completed: number; reachable: number };
type Probe = (name: string) => Promise<{ delay: number }>;
const maxConcurrentProbes = 20;

const nonEndpoints = new Set(["COMPATIBLE", "REJECT", "REJECT-DROP", "PASS", "PASS-RULE", "DNS", "REMATCH"]);

// Offline catalogs can contain references to groups whose provider has not
// been loaded yet. They have no endpoint through which to measure a delay.
export function canTestLatency(nodes: Record<string, ProxyEntry>, name: string) {
  return Object.hasOwn(nodes, name) && !nonEndpoints.has(name) && nodes[name].all?.length !== 0;
}

// Share one queue between the group controls and individual latency buttons.
// A node in overlapping groups should only use one native request at a time.
export function createLatencyQueue(probe: Probe) {
  const waiting = new Set<string>();
  const pending = new Map<string, Set<Batch>>();
  const delays = new Map<string, number>();
  const batches = new Map<string, Batch>();
  const listeners = new Set<() => void>();
  let revision = 0;

  function publish() {
    revision++;
    listeners.forEach((listener) => listener());
  }

  async function measure(name: string) {
    const owners = pending.get(name)!;
    let value = 0;
    try {
      const { delay } = await probe(name);
      if (Number.isFinite(delay) && delay > 0) value = delay;
    } catch {
      // A failed node must not prevent the remaining probes from starting.
    }
    if (pending.get(name) !== owners) return;
    pending.delete(name);
    delays.set(name, value);
    for (const batch of owners) {
      batch.completed++;
      if (value > 0) batch.reachable++;
    }
    publish();
    drain();
  }

  function drain() {
    for (const name of waiting) {
      if (pending.size - waiting.size >= maxConcurrentProbes) break;
      waiting.delete(name);
      void measure(name);
    }
  }

  function test(names: string[], group?: string) {
    const targets = new Set(names);
    if (!targets.size) return;
    const previous = group && batches.get(group);
    if (previous && previous.completed < previous.total) return;
    const batch = { completed: 0, reachable: 0, total: targets.size };
    if (group) batches.set(group, batch);
    for (const name of targets) {
      if (!pending.has(name)) {
        pending.set(name, new Set());
        waiting.add(name);
      }
      if (group) pending.get(name)!.add(batch);
    }
    publish();
    drain();
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (listeners.size) return;
      // Native requests cannot be cancelled. Drop their late results and
      // never start queued tests in a different profile or connection.
      pending.clear();
      waiting.clear();
      batches.clear();
    };
  }

  function compare(names: string[], signal: AbortSignal) {
    return new Promise<ReadonlyMap<string, number>>((resolve, reject) => {
      if (signal.aborted || !names.length) {reject(new Error("Cancelled")); return;}
      const leave = subscribe(() => {
        if (names.some(n => pending.has(n))) return;
        signal.removeEventListener("abort", abort);
        leave();
        resolve(new Map(names.map(name => [name, delays.get(name) ?? 0])));
      });
      const abort = () => {leave();reject(new Error("Cancelled"));};
      signal.addEventListener("abort", abort, {once:true});
      test(names);
    });
  }

  return { test, delays, pending, batches, compare, subscribe, snapshot: () => revision };
}
