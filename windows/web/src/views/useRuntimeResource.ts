import { useCallback, useEffect, useState } from "react";
import { messageOf } from "@/runtime";

type Snapshot<T> = { scope: string; data?: T; error?: string };

export function useRuntimeResource<T>(load: () => Promise<T>, enabled: boolean, interval: number, scope = "",
                                      equal?: (previous: T, next: T) => boolean) {
  const [snapshot, setSnapshot] = useState<Snapshot<T>>();
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    let pending = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function read() {
      if (pending || document.hidden) return;
      pending = true;
      clearTimeout(timer);
      try {
        const data = await load();
        if (current) setSnapshot(previous => {
          if (equal && previous?.scope === scope && !previous.error && previous.data !== undefined
            && equal(previous.data, data)) return previous;
          return { scope, data };
        });
      } catch (error) {
        if (current) setSnapshot((previous) => ({
          scope,
          data: previous?.scope === scope ? previous.data : undefined,
          error: messageOf(error),
        }));
      } finally {
        pending = false;
        if (current && interval) timer = setTimeout(() => void read(), interval);
      }
    }

    function onVisibilityChange() {
      if (!document.hidden) void read();
    }

    void read();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      current = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [enabled, interval, load, revision, scope, equal]);

  const reload = useCallback(() => setRevision((value) => value + 1), []);
  const matching = enabled && snapshot?.scope === scope ? snapshot : undefined;
  return { data: matching?.data, error: matching?.error, loading: enabled && !matching, reload };
}
