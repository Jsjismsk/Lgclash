import { useEffect, useState } from "react";
import { Eraser } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RequestIcon, type RequestState } from "@/RequestFeedback";
import { notifyRequestFailure, withPendingFeedback } from "@/feedback";
import { t } from "@/locale";
import { request } from "@/proxy";

export function DnsCacheButton({ compact = false, disabled }: { compact?: boolean; disabled: boolean }) {
  const [state, setState] = useState<RequestState>("idle");
  const pending = state === "pending";
  const active = pending || state === "success";

  useEffect(() => {
    if (state !== "success") return;
    const timer = window.setTimeout(() => setState("idle"), 1600);
    return () => window.clearTimeout(timer);
  }, [state]);

  async function clearCache() {
    if (disabled || active) return;
    setState("pending");
    try {
      await withPendingFeedback(request<void>({ action: "updateResource", kind: "DNS", name: "" }));
      setState("success");
    } catch {
      setState("error");
      notifyRequestFailure(t("无法清空 DNS 缓存，请检查代理连接。", "Could not clear the DNS cache. Check the connection."));
    }
  }

  const label = pending ? t("清空中…", "Clearing…")
    : state === "success" ? t("缓存已清空", "Cache cleared")
    : state === "error" ? t("清空失败，重试", "Failed. Retry")
    : t("清空 DNS 缓存", "Clear DNS cache");
  return (
    <Button type="button" variant="outline" size={compact ? "default" : "lg"}
      className={compact ? "request-cache" : "w-full"} data-state={state}
      aria-label={state === "idle" ? t("清空所有 DNS 缓存", "Clear all DNS caches") : label}
      aria-live="polite" aria-busy={pending} disabled={disabled || active} onClick={clearCache}>
      <RequestIcon state={state}><Eraser data-icon="inline-start" /></RequestIcon>
      {label}
    </Button>
  );
}
