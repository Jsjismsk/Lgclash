import { useLayoutEffect, useRef } from "react";
import { scrollPlan } from "../currentNode";
import "./CurrentNodeLabel.css";

export function CurrentNodeLabel({ text, reduced = false }: { text: string; reduced?: boolean }) {
  const viewport = useRef<HTMLElement>(null);
  const line = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const box = viewport.current;
    const content = line.current;
    if (!box || !content || reduced || !content.animate) return;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let animation: Animation | undefined;
    let distance = 0;
    const update = () => {
      // Layout widths are unaffected by card tilt and the text's own transform.
      const plan = scrollPlan(parseFloat(getComputedStyle(content).width), parseFloat(getComputedStyle(box).width));
      const next = motion.matches || !plan ? 0 : plan.distance;
      if (next !== distance) {
        distance = next;
        animation?.cancel();
        animation = undefined;
        if (plan && next > 0) {
          const end = "translateX(-" + next + "px)";
          animation = content.animate([
            { transform: "translateX(0)" }, { transform: "translateX(0)", offset: plan.hold },
            { transform: end, offset: 1 - plan.hold }, { transform: end },
          ], { duration: plan.duration, iterations: Infinity, direction: "alternate" });
        }
      }
      if (document.hidden) animation?.pause();
      else if (animation?.playState === "paused") animation.play();
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(box);
    observer.observe(content);
    motion.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      observer.disconnect();
      motion.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", update);
      animation?.cancel();
    };
  }, [text, reduced]);

  return (
    <strong ref={viewport} className="current-node-label" title={text} data-static={reduced || undefined}>
      <bdi ref={line}>{text}</bdi>
    </strong>
  );
}
