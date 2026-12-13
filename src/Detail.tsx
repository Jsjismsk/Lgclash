import { t } from "@/locale";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { onBackButtonPress } from "@tauri-apps/api/app";
import { ChevronLeft } from "lucide-react";
import { HeaderButton } from "@/Toolbar";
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

export function DetailHeader({ title, back, onBack = back, children }: {
  title: string; back: () => void; onBack?: () => void; children?: ReactNode;
}) {
  useBack(onBack);
  return (
    <header className="page-header">
      <HeaderButton
        iconOnly
        aria-label={t("返回", "Back")}
        icon={<ChevronLeft aria-hidden />}
        onClick={back}
      />
      <PageTitle>{title}</PageTitle>
      {children && <div className="page-header-actions">{children}</div>}
    </header>
  );
}
