import { memo } from "react";
import WarpText from "@/components/WarpText";

// Each destination mounts its own title. Status and latency updates keep it in place.
export const PageTitle = memo(function PageTitle({ children }: { children: string }) {
  return (
    <h1>
      {localStorage.getItem("motion") === "off" ? children : <WarpText text={children} />}
    </h1>
  );
});
