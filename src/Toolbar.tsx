import { GlassButton, GlassButtonGroup, type GlassButtonProps } from "@/components/liquid-glass";
import { cn } from "cn";
import type { ComponentProps } from "react";
import "./buttons.css";

type ButtonProps = Omit<GlassButtonProps, "size"> & { iconOnly?: boolean };

export function HeaderButton({ iconOnly, className = "", ...props }: ButtonProps) {
  return <GlassButton material="tinted" pull={false} size="md"
    className={cn("toolbar-glass toolbar-button bg-ice text-ink", iconOnly && "toolbar-icon", className)}
    {...props} />;
}

type GroupProps = Omit<ComponentProps<typeof GlassButtonGroup>, "size">;

export function HeaderButtonGroup({ className = "", ...props }: GroupProps) {
  return <GlassButtonGroup material="tinted" size="md" className={cn("toolbar-glass toolbar-group bg-ice text-ink", className)} {...props} />;
}
