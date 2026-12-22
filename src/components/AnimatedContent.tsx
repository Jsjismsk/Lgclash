// React Bits AnimatedContent, adapted for route mounts in a scrolling WebView.
// See THIRD_PARTY_NOTICES.txt.
import { pageMotion } from "../experience/Studio";
import { useLayoutEffect, useRef, type HTMLAttributes } from "react";

type Props = HTMLAttributes<HTMLDivElement> & {
  initialScrollTop?: number;
  distance?: number;
  duration?: number;
  stagger?: number;
};

// GSAP's power3.out is a quartic ease-out. Sample the same curve for the
// compositor, including on older WebViews without CSS linear() easing.
const curve = Array.from({ length: 49 }, (_, i) => 1 - (1 - i / 48) ** 4);
const easing = `linear(${curve.map(n => n.toFixed(6)).join(",")})`;
const nativeEasing = CSS.supports("animation-timing-function", easing);

// Only split layout groups. A control and its glass, text and icons move together.
function items(container: Element): Element[] {
  return Array.from(container.children).flatMap(child =>
    child.hasAttribute("data-stagger") ? items(child) : [child],
  );
}

export default function AnimatedContent({
  initialScrollTop = 0, distance, duration, stagger,
  ...props
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const restored = useRef(initialScrollTop);

  useLayoutEffect(() => {
    const el = ref.current!;
    if (restored.current > 0) el.scrollTop = restored.current;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (localStorage.getItem("motion") === "off" || reduced.matches || document.hidden) return;

    // Measure once after restoring the page. Large subscriptions should cost
    // only one tween per visible group, even when returning far down a list.
    const pace = pageMotion();
    if (!pace.duration) return;
    // A sustained slow frame rate calls for a single opacity layer. In that
    // mode the WebView can skip both layout reads and per-control promotion.
    const fadeOnly = pace.rise === 0;
    const view = fadeOnly ? null : el.getBoundingClientRect();
    const targets = !view ? [el] : items(el).filter(target => {
      const rect = target.getBoundingClientRect();
      return rect.height > 0 && rect.bottom > view.top && rect.top < view.bottom;
    });
    if (!targets.length) return;

    const keyframes = fadeOnly ? [{ opacity: .2 }, { opacity: 1 }] :
      (nativeEasing ? [0, 1] : curve).map(progress => ({
        transform: `translateY(${(distance ?? pace.rise) * (1 - progress)}px)`,
        opacity: progress,
      }));
    const gap = Math.min(stagger == null ? pace.gap : stagger * 1000, 220 / Math.max(1, targets.length - 1));
    const animations: Animation[] = [];
    targets.forEach((target, i) => {
      const delay = gap * i;
      animations.push(target.animate(keyframes, {
        duration: duration == null || fadeOnly ? pace.duration : duration * 1000,
        easing: fadeOnly ? "cubic-bezier(.2,.85,.25,1)" : nativeEasing ? easing : "linear", delay, fill: "backwards",
      }));
      // Keep controls waiting for their entrance out of hit testing and focus.
      if (delay) animations.push(target.animate([{ visibility: "hidden" }, { visibility: "hidden" }], delay));
    });
    const finish = () => animations.forEach(animation => animation.cancel());
    reduced.addEventListener("change", finish, { once: true });
    document.addEventListener("visibilitychange", finish, { once: true });
    return () => {
      reduced.removeEventListener("change", finish);
      document.removeEventListener("visibilitychange", finish);
      finish();
    };
  }, [distance, duration, stagger]);

  return <div ref={ref} {...props} />;
}
