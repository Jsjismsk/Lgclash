// React Bits AnimatedContent, adapted for route mounts in a scrolling WebView.
// See THIRD_PARTY_NOTICES.txt. No ScrollTrigger or idle scroll listeners needed.
import { useLayoutEffect, useRef, type HTMLAttributes } from "react";
import { gsap } from "gsap";

type Props = HTMLAttributes<HTMLDivElement> & {
  initialScrollTop?: number;
  distance?: number;
  duration?: number;
  ease?: string;
  stagger?: number;
};

// Only split layout groups. A control and its glass, text and icons move together.
function items(container: Element): Element[] {
  return Array.from(container.children).flatMap(child =>
    child.hasAttribute("data-stagger") ? items(child) : [child],
  );
}

export default function AnimatedContent({
  initialScrollTop = 0, distance = 100, duration = 0.8, ease = "power3.out", stagger = 0.08,
  ...props
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const restored = useRef(initialScrollTop);

  useLayoutEffect(() => {
    const el = ref.current!;
    el.scrollTop = restored.current;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (localStorage.getItem("motion") === "off" || reduced.matches || document.hidden) return;

    // Measure once after restoring the page. Large subscriptions should cost
    // only one tween per visible group, even when returning far down a list.
    const view = el.getBoundingClientRect();
    const targets = items(el).filter(target => {
      const rect = target.getBoundingClientRect();
      return rect.height > 0 && rect.bottom > view.top && rect.top < view.bottom;
    });
    if (!targets.length) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(targets, { y: distance, autoAlpha: 0 }, {
        y: 0, autoAlpha: 1, duration, ease,
        stagger: { amount: Math.min(0.4, stagger * (targets.length - 1)) },
        clearProps: "transform,opacity,visibility",
      });
    }, el);
    const finish = () => ctx.revert();
    reduced.addEventListener("change", finish, { once: true });
    document.addEventListener("visibilitychange", finish, { once: true });
    return () => {
      reduced.removeEventListener("change", finish);
      document.removeEventListener("visibilitychange", finish);
      ctx.revert();
    };
  }, [distance, duration, ease, stagger]);

  return <div ref={ref} {...props} />;
}
