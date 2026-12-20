import { memo } from "react";
import { StillOrb } from "../experience/StillOrb";
import { orbMotion } from "../routing/OrbControl";
import Strands from "@/components/Strands";
import { useAppearance } from "./appearance";

export const Orb = memo(function Orb({ connected = false, busy = false, down = 0, up = 0 }: { connected?: boolean; busy?: boolean; down?: number; up?: number }) {
  const { prefs: { colors }, dark, budget, graphics } = useAppearance();
  if (graphics === "static") return <StillOrb colors={colors} dark={dark}/>;
  return (
    <Strands maxDevicePixelRatio={budget==="light" ? 1 : graphics === "balanced" ? 1.5 : 2} colors={colors} lightMode={!dark} glassSize={1.04}
      {...orbMotion(connected, busy, down, up)}
      fallback={<StillOrb colors={colors} dark={dark}/>} />
  );
});
