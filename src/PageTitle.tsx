import { memo } from "react";
import { useAppearance } from "@/theme/appearance";
import WarpText from "@/components/WarpText";

// Each destination mounts its own title. Status and latency updates keep it in place.
export const PageTitle = memo(function PageTitle({ children }: { children: string }) {
  const { graphics } = useAppearance();
  return (
    <h1>
      {graphics === "static" || localStorage.getItem("motion") === "off" ? children : <WarpText text={children} />}
    </h1>
  );
});
