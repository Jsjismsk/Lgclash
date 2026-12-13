// React Bits CometDial, adapted for a read-only subscription meter.
// Keep the 320° sweep, tapered trail and moving head. Animate the paths as a
// group so a full list needs no per-frame JS or gesture handlers.
import { memo, useLayoutEffect, useRef } from "react";
import { t } from "@/locale";
import "./CometDial.css";

const radius = 80;
const sweep = 320;
const start = 90 + (360 - sweep) / 2;
const thickness = 8;
const segments = 12;
const pointAt = (degrees: number) => {
  const angle = degrees * Math.PI / 180;
  return [100 + Math.cos(angle) * radius, 100 + Math.sin(angle) * radius];
};
function arcPath(a: number, b: number) {
  const [x0, y0] = pointAt(a);
  const [x1, y1] = pointAt(b);
  return `M${x0} ${y0} A${radius} ${radius} 0 ${b - a > 180 ? 1 : 0} 1 ${x1} ${y1}`;
}

const track = arcPath(start, start + sweep);
const trail = Array.from({ length: segments }, (_, i) => {
  const weight = 1 - i / segments;
  return <path key={i} d={arcPath(-6 * (i + 1), -6 * i)}
    strokeWidth={thickness + 12 * weight} opacity={weight} />;
});
const rotate = (value: number) => `rotate(${start + value * sweep / 100}deg)`;

export const CometDial = memo(function CometDial({ value }: { value: number }) {
  const lit = useRef<SVGPathElement>(null);
  const head = useRef<SVGGElement>(null);
  const tail = useRef<SVGGElement>(null);
  const last = useRef(0);
  const reading = value > 0 && value < 1 ? "<1" : value > 99 && value < 100 ? ">99" : Math.round(value);

  useLayoutEffect(() => {
    const from = last.current;
    last.current = value;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    if (Math.abs(value - from) < 0.5 || motion.matches || document.hidden || localStorage.getItem("motion") === "off") return;

    const timing = { duration: 580, easing: "cubic-bezier(.24,.72,.25,1)" };
    const direction = value > from ? 1 : -1;
    const animations = [
      lit.current!.animate([{ strokeDashoffset: 100 - from }, { strokeDashoffset: 100 - value }], timing),
      head.current!.animate([{ transform: rotate(from) }, { transform: rotate(value) }], timing),
      tail.current!.animate([
        { opacity: 0, transform: `scaleY(${direction})` },
        { opacity: Math.min(1, Math.abs(value - from) / 36), transform: `scaleY(${direction})`, offset: .25 },
        { opacity: 0, transform: `scaleY(${direction})` },
      ], timing.duration),
    ];
    const stop = () => animations.forEach(animation => animation.cancel());
    motion.addEventListener("change", stop, { once: true });
    return () => {
      motion.removeEventListener("change", stop);
      stop();
    };
  }, [value]);

  return <span className="comet-dial" role="meter" aria-label={t("剩余流量", "Data remaining")}
    aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-valuetext={`${reading}%`}>
    <svg aria-hidden viewBox="0 0 200 200" focusable="false" fill="none" strokeLinecap="round">
      <path d={track} stroke="var(--color-ink)" opacity=".2" strokeWidth={thickness} />
      <path ref={lit} d={track} stroke="currentColor" opacity=".75" strokeWidth={thickness}
        pathLength="100" strokeDasharray="100" strokeDashoffset={100 - value} />
      <g ref={head} style={{ transform: rotate(value) }}>
        <g ref={tail} stroke="currentColor" opacity="0">{trail}</g>
        <circle cx={100 + radius} cy="100" r="13" fill="currentColor" />
      </g>
    </svg>
    <span aria-hidden className="comet-dial__value">{reading}<span>%</span></span>
  </span>;
});
