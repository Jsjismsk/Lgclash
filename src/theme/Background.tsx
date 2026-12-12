import { memo, Suspense, useEffect, useRef, useState } from "react";
import { useAppearance } from "./appearance";
import { EffectScene, type Effect } from "./effects";

const frames = import.meta.glob<string>("../assets/backgrounds/*.webp", {
  eager: true, query: "?url", import: "default",
});

export const preview = (name: Effect, dark: boolean) =>
  frames[`../assets/backgrounds/${name}-${dark ? "dark" : "light"}.webp`];

// Cap contrast for dense, full-screen patterns. The system color sits behind them.
const density = {
  DotGrid: 1, Aurora: 0.58, Silk: 0.43, Galaxy: 0.9, GradientBlinds: 0.55,
  LineWaves: 0.54, Iridescence: 0.4, LightRays: 0.85, Waves: 0.56, ShapeGrid: 0.55,
  photo: 0.5,
};

const Animated = memo(function Animated({ name, dark, accent }: {
  name: Effect; dark: boolean; accent: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const canvas = host.current?.querySelector("canvas");
    if (!canvas || name === "ShapeGrid" || name === "DotGrid") return;
    const gl = canvas.getContext("webgl2");
    if (!gl || gl.isContextLost()) {
      setFailed(true);
      return;
    }
    const onLost = () => setFailed(true);
    canvas.addEventListener("webglcontextlost", onLost);
    return () => canvas.removeEventListener("webglcontextlost", onLost);
  }, [name]);

  return failed ? <img src={preview(name, dark)} alt="" /> : (
    <div ref={host} className="effect-scene">
      <EffectScene name={name} dark={dark} accent={accent} />
    </div>
  );
});

export function Background() {
  const { prefs, ink, photo, dark, reduceMotion } = useAppearance();
  const { background, intensity, motion } = prefs;
  if (background === "solid") return null;
  const animated = motion && !reduceMotion;
  const opacity = intensity / 100 * density[background];

  return (
    <div className="app-background" data-glass-skip="" data-effect={background} aria-hidden="true" style={{ opacity }}>
      {background === "photo" ? (photo && <img src={photo} alt="" />) :
        !animated ? <img src={preview(background, dark)} alt="" /> :
        <Suspense fallback={<img src={preview(background, dark)} alt="" />}>
          <Animated key={background} name={background} dark={dark} accent={ink} />
        </Suspense>}
    </div>
  );
}
