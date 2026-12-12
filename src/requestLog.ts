import { useEffect, useState } from "react";
import { android, request, type RequestKind } from "@/proxy";

export type RequestEntry = {
  id: string;
  time: number;
  host: string;
  status: string;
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
};

type Update = {
  running: boolean;
  revision: number;
  normalCount: number;
  dnsCount: number;
  items?: RequestEntry[];
};

type Snapshot = Update & { kind: RequestKind; items: RequestEntry[] };

// Each read loop starts with a full snapshot. Subsequent replies can contain
// just the counts and revision, without crossing JNI with the same rows again.
export function useRequestLog(kind: RequestKind, held: boolean) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [problem, setProblem] = useState("");
  const [clearing, setClearing] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!android || held || clearing) return;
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
          if (old?.kind === kind && old.revision === next.revision && old.running === next.running) return old;
          const items = next.items ?? (old?.kind === kind ? old.items : []);
          return { ...next, kind, items: next.running ? items : [] };
        });
        setProblem("");
        if (next.running) delay = 650;
      } catch {
        if (!disposed) setProblem("读取请求失败");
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
  }, [kind, held, clearing, retry]);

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

  return {
    snapshot, problem, clear, clearing,
    reload: () => setRetry(n => n + 1),
  };
}
