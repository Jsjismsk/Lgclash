import { t } from "@/locale";
import { useEffect, type ReactNode } from "react";
import { onBackButtonPress } from "@tauri-apps/api/app";
import { ChevronLeft } from "lucide-react";
import { GlassButton } from "@/components/liquid-glass";
import { PageTitle } from "@/PageTitle";
import { android } from "@/proxy";

// Release the listener on exit so Android keeps its normal back gesture at the root.
export function useBack(back?: () => void) {
  useEffect(() => {
    if (!back) return;
    const listener = android ? onBackButtonPress(back).catch(() => null) : null;
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) back?.();
    }
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("keydown", handleKey);
      void listener?.then((sub) => sub?.unregister()).catch(() => {});
    };
  }, [back]);
}

export function DetailHeader({ title, back, children }: { title: string; back: () => void; children?: ReactNode }) {
  useBack(back);
  return (
    <header className="flex items-center gap-3">
      <GlassButton
        aria-label={t("返回", "Back")}
        icon={<ChevronLeft />}
        className="w-10 bg-ice px-0! text-ink"
        material="tinted"
        onClick={back}
      />
      <PageTitle>{title}</PageTitle>
      {children}
    </header>
  );
}
