// React Bits LogoLoop, adapted for fixed-size SVG nodes in a horizontal track.
// See THIRD_PARTY_NOTICES.txt. Each list fills at least one viewport, so the
// two copies can loop in the compositor without measuring icons every frame.
import { memo, useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import "./LogoLoop.css";

type Props = {
  logos: readonly { title: string; node: ReactNode }[];
  ariaLabel: string;
  speed?: number;
  logoHeight?: number;
  gap?: number;
};

// Smooth edge mask from LogoLoop, computed once for the left and right fades.
const smootherstep = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const stops = Array.from({ length: 13 }, (_, i) => {
  const color = `rgba(0,0,0,${smootherstep(i / 12).toFixed(4)})`;
  return [`${color} ${i}%`, `${color} ${100 - i}%`];
});
const mask = `linear-gradient(to right, ${stops.map(([left]) => left)}, ${stops.map(([, right]) => right).reverse()})`;

export const LogoLoop = memo(function LogoLoop({ logos, ariaLabel, speed = 32, logoHeight = 32, gap = 32 }: Props) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = root.current!;
    const observer = new IntersectionObserver(([entry]) =>
      element.toggleAttribute("data-visible", entry.isIntersecting));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="logoloop" ref={root} role="region" aria-label={ariaLabel} style={{
      "--logoloop-gap": `${gap}px`,
      "--logoloop-logoHeight": `${logoHeight}px`,
      "--logoloop-period": `${(gap + logoHeight) * logos.length / speed}s`,
      "--logoloop-mask": mask,
    } as CSSProperties}>
      <div className="logoloop__track">
        {[0, 1].map(copy => (
          <ul className="logoloop__list" key={copy} aria-hidden={copy !== 0}>
            {logos.map(({ node, title }) => (
              <li className="logoloop__item" key={title}>
                <span className="logoloop__node" role="img" aria-label={title}>{node}</span>
              </li>
            ))}
          </ul>
        ))}
      </div>
    </div>
  );
});
