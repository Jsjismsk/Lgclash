import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";
import type { GlassActionState } from "@/components/liquid-glass";

export type RequestState = GlassActionState | "error";

// Toolbar items already share a glass body. Use the kit's spin and draw
// animations inside that button, keeping its hit target and icon size fixed.
export function RequestIcon({ state, children }: { state: RequestState; children?: ReactNode }) {
  if (state === "idle") return <>{children}</>;
  if (state === "error") return <CircleAlert aria-hidden className="text-secondary" />;
  return (
    <svg key={state} aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round"
      data-glass-spin={state === "pending" ? "" : undefined}
      className={state === "success" ? "request-check text-success" : undefined}>
      {state === "pending"
        ? <path d="M21 12a9 9 0 1 1-6.22-8.56" />
        : <path data-glass-draw="" d="M4.5 12.75l6 6 9-13.5" />}
    </svg>
  );
}
