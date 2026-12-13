import { t } from "@/locale";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { onBackButtonPress } from "@tauri-apps/api/app";
import { ChevronLeft } from "lucide-react";
import { GlassButton } from "@/components/liquid-glass";
import { Button } from "@/components/ui/button";
import { PageTitle } from "@/PageTitle";
import { android } from "@/proxy";

// Release the listener on exit so Android keeps its normal back gesture at the root.
export function useBack(back?: () => void) {
  // Keep the native subscription in place when a picker opens or closes.
  const latest = useRef(back);
  const enabled = !!back;
  useLayoutEffect(() => {
    latest.current = back;
    return () => { latest.current = undefined; };
  }, [back]);
  useEffect(() => {
    if (!enabled) return;
    const handleBack = () => latest.current?.();
    const listener = android ? onBackButtonPress(handleBack).catch(() => null) : null;
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) handleBack();
    }
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("keydown", handleKey);
      void listener?.then((sub) => sub?.unregister()).catch(() => {});
    };
  }, [enabled]);
}

export function DetailHeader({ title, back, children, glass }: {
  title: string; back: () => void; children?: ReactNode; glass?: boolean;
}) {
  useBack(back);
  return (
    <header className="flex items-center gap-3">
      {glass ? <GlassButton
        aria-label={t("返回", "Back")}
        icon={<ChevronLeft />}
        className="w-10 bg-ice px-0! text-ink"
        material="tinted"
        onClick={back}
      /> : <Button type="button" size="icon-lg" variant="outline" aria-label={t("返回", "Back")} onClick={back}>
        <ChevronLeft aria-hidden />
      </Button>}
      <PageTitle>{title}</PageTitle>
      {children}
    </header>
  );
}
