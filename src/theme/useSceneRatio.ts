import { useEffect, useState } from "react";
import { sceneRatio } from "./graphics";
import { subscribePressure } from "./sceneFrames";

// A resize changes the texture size once, after the final layout. Changing
// the pixel ratio never affects the dimensions of the visible DOM or text.
export function useSceneRatio(name: string, full: boolean, enabled: boolean) {
  const [ratio, setRatio] = useState(() => sceneRatio(innerWidth, innerHeight, full, name, 0));
  useEffect(() => {
    if (!enabled) return;
    let timer = 0;
    let pressure = 0;
    const resize = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { timer = 0; measure(); }, 160);
    };
    const measure = () => setRatio(sceneRatio(innerWidth, innerHeight, full, name, pressure));
    const unsubscribe = subscribePressure(level => {
      pressure = level;
      if (!timer) measure();
    });
    window.addEventListener("resize", resize);
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
      window.removeEventListener("resize", resize);
    };
  }, [enabled, full, name]);
  return ratio;
}
