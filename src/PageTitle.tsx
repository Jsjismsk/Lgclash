import { memo } from "react";
import SplitText from "@/components/SplitText";

// One short entrance per primary page. Traffic and latency updates never resplit the title.
export const PageTitle = memo(function PageTitle({ children }: { children: string }) {
  return (
    <SplitText
      tag="h1"
      text={children}
      textAlign="left"
      trigger="load"
      splitType={children.includes(" ") ? "words" : "chars"}
      duration={0.22}
      delay={32}
      from={{ opacity: 0.5, y: 5 }}
      to={{ opacity: 1, y: 0 }}
    />
  );
});
