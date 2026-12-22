import { Button } from "@ui-sdk/react/button";
import { GlassButtonGroup, type GlassButtonProps } from "@/components/liquid-glass";
import { GlassLayer, GlassSwap } from "@/components/liquid-glass/glass-layer";
import { useAppearance } from "@/theme/appearance";
import { cn } from "cn";
import type { ComponentProps } from "react";
import "./buttons.css";

type ButtonProps = Omit<GlassButtonProps, "size" | "material" | "pull" | "tint" | "asChild" | "tempo"> & { iconOnly?: boolean };

// Keep a single button and focus target while the renderer changes. On
// constrained devices use the tinted surface without a per-button GL pass.
export function HeaderButton({ iconOnly, icon, iconPosition = "end", children, className, ...props }: ButtonProps) {
  const { graphics, budget } = useAppearance();
  const lightweight = graphics === "static" || budget === "light";
  return <Button type="button" data-glass-host="" data-light-tint={lightweight || undefined}
    className={cn("toolbar-glass toolbar-button bg-ice text-ink inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 px-5 text-sm font-semibold whitespace-nowrap select-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-40 aria-disabled:opacity-40 [&_svg]:size-4 [&_svg]:shrink-0",
      iconOnly && "toolbar-icon", className)} {...props}>
    {!lightweight && <GlassLayer material="tinted" pull={false} />}
    {icon && iconPosition === "start" && <GlassSwap>{icon}</GlassSwap>}
    {children != null && <GlassSwap>{children}</GlassSwap>}
    {icon && iconPosition === "end" && <GlassSwap>{icon}</GlassSwap>}
  </Button>;
}

type GroupProps = Omit<ComponentProps<typeof GlassButtonGroup>, "size">;

export function HeaderButtonGroup({ className = "", ...props }: GroupProps) {
  return <GlassButtonGroup material="tinted" size="md" className={cn("toolbar-glass toolbar-group bg-ice text-ink", className)} {...props} />;
}
