import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { t } from "@/locale";
import { request, type Status } from "@/proxy";

type Report = {
  done: boolean;
  total: number;
  completed: number;
  results: { name: string; ms: number }[];
};
type Job = { id?: string; timer?: number };
type Progress = { group: string; name: string; subset?: Set<string>; total: number; completed: number };

function cancel(job: Job) {
  clearTimeout(job.timer);
  if (job.id) void request({ action: "cancelDelayTest", id: job.id }).catch(() => {});
}

// Owned by the app so a tab switch can unmount the node list without losing a test.
export function useDelayTest(status: Status) {
  const current = useRef<Job | null>(null);
  const [delays, setDelays] = useState(new Map<string, number>());
  const [progress, setProgress] = useState<Progress | null>(null);
  const [hasError, setHasError] = useState(false);
  const error = hasError
    ? t("无法测试所选节点，请检查配置或启动代理后重试。", "Couldn’t test these proxies. Check the profile or connect and try again.")
    : "";

  useLayoutEffect(() => {
    setDelays(old => old.size ? new Map() : old);
    setProgress(null);
    setHasError(false);
    return () => {
      if (current.current) cancel(current.current);
      current.current = null;
    };
  }, [status.profile?.id, status.profile?.updatedAt, status.profile?.overrideRevision, status.startedAt]);

  const stop = useCallback(() => {
    if (current.current) cancel(current.current);
    current.current = null;
    setProgress(null);
  }, []);

  const test = useCallback(async (group: string, name = "", subset?: string[]) => {
    if (!group || current.current || subset?.length === 0) return;
    const job: Job = {};
    current.current = job;
    setHasError(false);
    const target = { group, name, subset: subset ? new Set(subset) : undefined };
    setProgress({ ...target, total: 0, completed: 0 });
    setDelays((old) => {
      if (!old.size || (name && !old.has(name))) return old;
      const next = new Map(old);
      if (name) next.delete(name);
      else for (const key of subset ?? status.groups.find((item) => item.name === group)?.options ?? []) next.delete(key);
      return next;
    });

    function failed() {
      if (current.current !== job) return;
      stop();
      setHasError(true);
    }

    async function poll(id: string) {
      try {
        const report = await request<Report>({ action: "delayResults", id });
        if (current.current !== job) return;
        if (report.results.length) {
          setDelays((old) => {
            const next = new Map(old);
            for (const result of report.results) next.set(result.name, result.ms);
            return next;
          });
        }
        if (report.done) {
          current.current = null;
          setProgress(null);
        } else {
          // Empty native polls are common while a slow endpoint is pending.
          // Keep the same snapshot so they don't redraw the page.
          setProgress(old => old?.total === report.total && old.completed === report.completed
            ? old : { ...target, total: report.total, completed: report.completed });
          job.timer = window.setTimeout(() => void poll(id), 200);
        }
      } catch {
        failed();
      }
    }

    try {
      const { id } = await request<{ id: string }>({ action: "startDelayTest", group, name, subset });
      job.id = id;
      // The user can stop or switch groups while the native start is in flight.
      if (current.current !== job) cancel(job);
      else await poll(id);
    } catch {
      failed();
    }
  }, [status.groups, stop]);

  return useMemo(() => ({ delays, progress, error, test, stop }), [delays, progress, error, test, stop]);
}

export type DelayTest = ReturnType<typeof useDelayTest>;
