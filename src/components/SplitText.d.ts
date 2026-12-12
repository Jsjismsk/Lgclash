import type { ComponentType, CSSProperties } from "react";
import type { gsap } from "gsap";

// Type the JS/CSS registry component without modifying its source.
export interface SplitTextProps {
  text: string;
  className?: string;
  tag?: "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "p" | "span" | "div";
  delay?: number;
  duration?: number;
  ease?: gsap.TweenVars["ease"];
  splitType?: "chars" | "words" | "lines" | "words,chars" | "lines,words" | "lines,words,chars";
  from?: gsap.TweenVars;
  to?: gsap.TweenVars;
  threshold?: number;
  rootMargin?: string;
  textAlign?: CSSProperties["textAlign"];
  trigger?: "load" | "view" | "click" | "hover";
  effect?: "rise" | "fade" | "blur" | "flip" | "pop" | "skew" | "wave";
  staggerFrom?: "start" | "center" | "end" | "edges" | "random" | number;
  mask?: boolean;
  loop?: boolean;
  loopDelay?: number;
  hoverEffect?: "none" | "wave" | "lift";
  color?: string;
  accentColor?: string;
  onLetterAnimationComplete?: () => void;
}

declare const SplitText: ComponentType<SplitTextProps>;
export default SplitText;
