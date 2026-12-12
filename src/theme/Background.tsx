import { Component, lazy, memo, Suspense } from "react";
import { useAppearance } from "./appearance";
import { EffectScene } from "./effects";
import { defaultColors } from "./palette";
import type { Background as Wallpaper, Effect } from "./catalog";

const frames = import.meta.glob<string>("../assets/backgrounds/*.webp", {
  eager: true, query: "?url&no-inline", import: "default",
});

export const preview = (name: Effect, dark: boolean) =>
  frames[`../assets/backgrounds/${name}-${dark ? "dark" : "light"}.webp`];

// Fine lines can be stronger than solid areas behind small labels.
const density: Partial<Record<Wallpaper, number>> = {
  DotGrid: 1, Aurora: 0.58, Silk: 0.43, Galaxy: 0.9, GradientBlinds: 0.55,
  LineWaves: 0.54, Iridescence: 0.4, LightRays: 0.85, Waves: 0.56, ShapeGrid: 0.55,
  DotField: 0.75, Particles: 0.82, PixelSnow: 0.85, MagnetLines: 0.72, Threads: 0.68,
  FloatingLines: 0.62, SideRays: 0.75, LineSpiral: 0.62, Topography: 0.64, photo: 0.5,
};

type SceneProps = { name: Effect; dark: boolean; colors: string[] };

function Still({ name, dark, colors }: SceneProps) {
  const custom = colors.length !== defaultColors.length || colors.some((color, i) => color !== defaultColors[i]);
  const tint = colors.length === 1 ? colors[0] : `linear-gradient(160deg, ${colors.join(",")})`;
  return <>
    <img src={preview(name, dark)} alt="" />
    {custom && <div className="absolute inset-0 mix-blend-color" style={{ background: tint }} />}
  </>;
}

const CanvasScene = lazy(() => import("./CanvasScene"));

// This probe is released immediately and only runs once, even when switching rapidly.
let webGL: boolean | undefined;
function supportsWebGL() {
  if (webGL === undefined) {
    const gl = document.createElement("canvas").getContext("webgl2");
    webGL = !!gl;
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return webGL;
}

// Keep graphics errors local to the wallpaper. Listen before the registry
// components start, without opening a second context on a 2D or WebGPU canvas.
class SceneBoundary extends Component<SceneProps> {
  state = { failed: false };
  fail = () => this.setState({ failed: true });

  static getDerivedStateFromError() {
    return { failed: true };
  }

  listen = (host: HTMLDivElement | null) => {
    if (!host || this.props.name === "DotGrid") return;
    host.addEventListener("webglcontextlost", this.fail, true);
    host.addEventListener("webglcontextcreationerror", this.fail, true);
    return () => {
      host.removeEventListener("webglcontextlost", this.fail, true);
      host.removeEventListener("webglcontextcreationerror", this.fail, true);
    };
  };

  render() {
    const { name, colors } = this.props;
    if (name === "AeroShards" || name === "ShapeWaves") {
      if (this.state.failed || !("gpu" in navigator)) {
        return <div className="effect-scene"><CanvasScene name={name} colors={colors} /></div>;
      }
    } else if (this.state.failed ||
        (name !== "DotGrid" && name !== "ShapeGrid" && name !== "GridMotion" && !supportsWebGL())) {
      return <Still {...this.props} />;
    }
    return (
      <div ref={this.listen} className="effect-scene">
        <EffectScene {...this.props} onError={this.fail} />
      </div>
    );
  }
}

const Animated = memo(SceneBoundary);

export function Background() {
  const { prefs, photo, dark, reduceMotion } = useAppearance();
  const { background, colors, intensity, motion } = prefs;
  if (background === "solid") return null;
  const opacity = intensity / 100 * (density[background] ?? 0.45);
  const scene = background === "photo" ? null : { name: background, dark, colors };

  return (
    <div className="app-background" data-glass-skip="" data-effect={background} aria-hidden="true" style={{ opacity }}>
      {!scene ? (photo && <img src={photo} alt="" />) :
        !motion || reduceMotion ? <Still {...scene} /> :
        <Suspense key={background} fallback={<Still {...scene} />}>
          <Animated {...scene} />
        </Suspense>}
    </div>
  );
}
