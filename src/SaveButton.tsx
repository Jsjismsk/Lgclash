import { useEffect, useRef, useState, type MouseEvent } from "react";
import { GlassActionButton, GlassButton, type GlassActionButtonProps } from "@/components/liquid-glass";
import { Button } from "@/components/ui/button";
import { gatherPage } from "@/components/liquid-glass/glass-gather";
import { t } from "@/locale";
import { RequestIcon } from "@/RequestFeedback";

export const successDuration = 1600;

// Only start the wave after the native operation has committed and the button
// has painted its success state. Keep its live check above the glass snapshot.
export function useSaveConfirmation() {
  const [button, setButton] = useState<HTMLElement>();
  useEffect(() => {
    if (!button) return;
    let stop: (() => void) | null = null;
    const frame = requestAnimationFrame(() => {
      if (!button.isConnected || button.closest("[inert]")) return;
      const rect = button.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const span = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      stop = gatherPage({ x, y }, { span, keep: button, skip: el => el === button });
    });
    const timer = window.setTimeout(() => setButton(undefined), successDuration);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      stop?.();
    };
  }, [button]);
  return { saved: !!button, confirm: setButton };
}

export function SaveButton({ busy, disabled, save, plain = false }: {
  busy: boolean; disabled: boolean; save: () => Promise<boolean>; plain?: boolean;
}) {
  const { saved, confirm } = useSaveConfirmation();
  const state = busy ? "pending" : saved ? "success" : "idle";
  const label = busy ? t("正在保存", "Saving") : saved ? t("已保存", "Saved") : t("保存", "Save");
  const props = {
    disabled: disabled || busy || saved,
    "aria-label": label,
    "aria-busy": busy,
    "data-state": state,
    onClick: async (event: MouseEvent<HTMLElement>) => {
      const target = event.currentTarget;
      if (await save() && target.isConnected) confirm(target);
    },
  };
  const icon = <RequestIcon state={state}>{label}</RequestIcon>;
  if (plain) return <Button type="button" className="save-button ml-auto min-w-14" {...props}>{icon}</Button>;
  return <GlassButton material="tinted" className="save-button ml-auto min-w-14 bg-glacier px-3! text-accent aria-busy:opacity-100!"
    {...props}>{icon}</GlassButton>;
}

// Save actions in forms keep the library's droplet, spinner and check animation.
export function SaveActionButton({ onAction, className, ...props }: GlassActionButtonProps) {
  const button = useRef<HTMLButtonElement | null>(null);
  const { confirm } = useSaveConfirmation();
  return <GlassActionButton {...props} className={`save-button ${className ?? ""}`}
    onClickCapture={(event: MouseEvent<HTMLButtonElement>) => { button.current = event.currentTarget; }}
    onAction={async () => {
      await onAction();
      if (button.current?.isConnected) confirm(button.current);
    }} />;
}
