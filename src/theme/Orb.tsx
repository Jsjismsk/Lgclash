import { memo, useId } from "react";
import { orbMotion } from "../routing/OrbControl";
import Strands from "@/components/Strands";
import { useAppearance } from "./appearance";

// Keep the same palette and silhouette on WebViews without WebGL2.
function StillOrb({ colors }: { colors: string[] }) {
  const id = useId();
  return (
    <svg viewBox="0 0 200 200" aria-hidden className="size-full">
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          {colors.map((color, i) => (
            <stop key={i} offset={i / Math.max(1, colors.length - 1)} stopColor={color} />
          ))}
        </linearGradient>
        <radialGradient id={id + "-glass"} cx=".4" cy=".28" r=".74">
          <stop stopColor="var(--color-paper)" />
          <stop offset=".78" stopColor="var(--color-ice)" />
          <stop offset="1" stopColor="var(--color-rule)" />
        </radialGradient>
      </defs>
      <circle cx="100" cy="100" r="87" stroke={`url(#${id})`} fill={`url(#${id}-glass)`} />
      <g fill={`url(#${id})`}>
        <path d="M14 100 C58 90 60 42 105 84 S158 107 186 100 C134 152 114 123 87 106 S52 107 14 100" />
        <path opacity=".64" d="M14 100 C63 138 72 46 125 91 Q170 110 186 100 Q156 101 113 87 C80 74 96 169 14 100" />
      </g>
    </svg>
  );
}

export const Orb = memo(function Orb({ connected = false, busy = false, down = 0, up = 0 }: { connected?: boolean; busy?: boolean; down?: number; up?: number }) {
  const { prefs: { colors }, dark, budget, graphics } = useAppearance();
  if (graphics === "static") return <StillOrb colors={colors} />;
  return (
    <Strands maxDevicePixelRatio={budget==="light" ? 1 : graphics === "balanced" ? 1.5 : 2} colors={colors} lightMode={!dark} glassSize={1.04}
      {...orbMotion(connected, busy, down, up)}
      fallback={<StillOrb colors={colors} />} />
  );
});
