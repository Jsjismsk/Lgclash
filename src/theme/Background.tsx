import { isOriginal } from "../experience/sceneTypes";
import { OriginalScene } from "../experience/OriginalScene";
import { Component, lazy, memo, Suspense } from "react";
import { useAppearance } from "./appearance";
import { EffectScene, preloadEffectScene } from "./effects";
import { graphicsSupport, wallpaperRatio } from "./graphics";
import { defaultColors } from "./palette";
import type { Effect } from "./catalog";

const frames = import.meta.glob<string>("../assets/backgrounds/*.webp", {
  eager: true, query: "?url&no-inline", import: "default",
});

const preview = (name: Effect, dark: boolean) =>
  frames[`../assets/backgrounds/${name}-${dark ? "dark" : "light"}.webp`];

type SceneProps = { name: Effect; dark: boolean; colors: string[]; full?: boolean; thumbnail?: boolean; maxDevicePixelRatio?: number };

export function Still({ name, dark, colors }: SceneProps) {
  const custom = colors.length !== defaultColors.length || colors.some((color, i) => color !== defaultColors[i]);
  const tint = colors.length === 1 ? colors[0] : `linear-gradient(160deg, ${colors.join(",")})`;
  return <>
    <img src={preview(name, dark)} alt="" />
    {custom && <div className="absolute inset-0 mix-blend-color" style={{ background: tint }} />}
  </>;
}

let canvasModule: Promise<typeof import("./CanvasScene")> | undefined;
const loadCanvasScene = () => canvasModule ??= import("./CanvasScene");
const CanvasScene = lazy(loadCanvasScene);

function needsStaticFallback(name: Effect) {
  return name !== "DotGrid" && name !== "ShapeGrid" && name !== "GridMotion" && graphicsSupport() === "unavailable";
}

export function preloadAnimatedThumbnail(name: Effect) {
  if (name === "AeroShards" || name === "ShapeWaves") return loadCanvasScene();
  return needsStaticFallback(name) ? Promise.resolve() : preloadEffectScene(name);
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
      if (this.props.thumbnail || this.state.failed || !("gpu" in navigator)) {
        const dpr = this.props.thumbnail ? 1 : this.props.maxDevicePixelRatio ?? (this.props.full ? window.devicePixelRatio : undefined);
        return <div className="effect-scene"><CanvasScene name={name} colors={colors} dpr={dpr} /></div>;
      }
    } else if (this.state.failed || needsStaticFallback(name)) {
      return <Still {...this.props} />;
    }
    return (
      <div ref={this.listen} className="effect-scene">
        <EffectScene {...this.props} onError={this.fail} />
      </div>
    );
  }
}

export const Animated = memo(SceneBoundary);

export function Background() {
  const { prefs, photo, dark, reduceMotion, graphics } = useAppearance();
  const { background, colors, intensity, motion } = prefs;
  if (background === "solid") return null;
  const opacity = intensity / 100;
  const scene = background === "photo" ? null : {
    name: background, dark, colors, full: intensity === 100,
    maxDevicePixelRatio: graphics === "balanced" ? wallpaperRatio(innerWidth, innerHeight) : undefined,
  };

  return (
    <div className="app-background" data-glass-skip="lens" data-effect={background} aria-hidden="true" style={{ opacity }}>
      {scene && isOriginal(scene.name) ? <OriginalScene name={scene.name} colors={colors} dark={dark}
        animated={motion && !reduceMotion && graphics!=="static"} balanced={graphics==="balanced" && intensity<100}/> :
        !scene ? (photo && <img src={photo} alt="" />) :
        !motion || reduceMotion || graphics === "static" ? <Still {...scene} /> :
        <Suspense key={background} fallback={<Still {...scene} />}>
          <Animated key={String(scene.full)} {...scene} />
        </Suspense>}
    </div>
  );
}
