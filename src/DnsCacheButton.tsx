import { useEffect, useState } from "react";
import { Check, Eraser, LoaderCircle, RotateCcw } from "lucide-react";
import { GlassButton } from "@/components/liquid-glass";
import { t } from "@/locale";
import { request } from "@/proxy";

export function DnsCacheButton({ compact = false, disabled }: { compact?: boolean; disabled: boolean }) {
  const [state, setState] = useState<"idle" | "pending" | "done" | "error">("idle");
  const pending = state === "pending";

  useEffect(() => {
    if (state !== "done") return;
    const timer = window.setTimeout(() => setState("idle"), 1800);
    return () => window.clearTimeout(timer);
  }, [state]);

  async function clearCache() {
    if (disabled || pending) return;
    setState("pending");
    try {
      await request<void>({ action: "updateResource", kind: "DNS", name: "" });
      setState("done");
    } catch {
      setState("error");
    }
  }

  const label = pending ? t("清空中…", "Clearing…")
    : state === "done" ? t("缓存已清空", "Cache cleared")
    : state === "error" ? t("清空失败，重试", "Failed. Retry")
    : t("清空 DNS 缓存", "Clear DNS cache");
  return (
    <GlassButton material="tinted" size={compact ? "sm" : "lg"}
      className={compact ? "h-10! min-w-32 px-3! bg-glacier text-accent" : "bg-glacier text-accent"}
      aria-label={state === "idle" ? t("清空所有 DNS 缓存", "Clear all DNS caches") : label}
      aria-live="polite" aria-busy={pending} disabled={disabled || pending}
      iconPosition="start" icon={pending ? <LoaderCircle className="animate-spin" />
        : state === "done" ? <Check /> : state === "error" ? <RotateCcw /> : <Eraser />}
      onClick={clearCache}>
      {label}
    </GlassButton>
  );
}
