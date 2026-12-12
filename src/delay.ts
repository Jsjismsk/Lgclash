import { useLayoutEffect, useRef, useState } from "react";
import { request, type Status } from "@/proxy";

type Report = {
  done: boolean;
  total: number;
  completed: number;
  results: { name: string; ms: number }[];
};
type Job = { id?: string; timer?: number };
type Progress = { group: string; name: string; total: number; completed: number };

function cancel(job: Job) {
  clearTimeout(job.timer);
  if (job.id) void request({ action: "cancelDelayTest", id: job.id }).catch(() => {});
}

// Owned by the app so a tab switch can unmount the node list without losing a test.
export function useDelayTest(status: Status) {
  const current = useRef<Job | null>(null);
  const [delays, setDelays] = useState(new Map<string, number>());
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState("");

  useLayoutEffect(() => {
    setDelays(new Map());
    setProgress(null);
    setError("");
    return () => {
      if (current.current) cancel(current.current);
      current.current = null;
    };
  }, [status.profile?.id, status.profile?.updatedAt, status.startedAt]);

  function stop() {
    if (current.current) cancel(current.current);
    current.current = null;
    setProgress(null);
  }

  async function test(group: string, name = "") {
    if (!group || current.current) return;
    const job: Job = {};
    current.current = job;
    setError("");
    setProgress({ group, name, total: 0, completed: 0 });
    setDelays((old) => {
      const next = new Map(old);
      if (name) next.delete(name);
      else for (const key of status.groups.find((item) => item.name === group)?.options ?? []) next.delete(key);
      return next;
    });

    function failed() {
      if (current.current !== job) return;
      stop();
      setError("无法测试所选节点，请检查配置或启动代理后重试。");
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
          setProgress({ group, name, total: report.total, completed: report.completed });
          job.timer = window.setTimeout(() => void poll(id), 200);
        }
      } catch {
        failed();
      }
    }

    try {
      const { id } = await request<{ id: string }>({ action: "startDelayTest", group, name });
      job.id = id;
      // The user can stop or switch groups while the native start is in flight.
      if (current.current !== job) cancel(job);
      else await poll(id);
    } catch {
      failed();
    }
  }

  return { delays, progress, error, test, stop };
}

export type DelayTest = ReturnType<typeof useDelayTest>;
