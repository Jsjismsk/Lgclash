import { lazy, useMemo, type ComponentType } from "react";
import DotGrid from "../components/DotGrid";
import { renderRatio } from "../components/backgrounds/renderRatio";
import { effects, type Effect } from "./backgroundCatalog";

// Every registry component (and its CSS) is a separate, local Vite chunk.
type Props = Record<string, unknown>;
const files = import.meta.glob<{ default: ComponentType<Props> }>("../components/backgrounds/*.jsx");
const modules = new Map<Effect, Promise<{ default: ComponentType<Props> }>>();
function loadScene(name: Effect) {
  let module = modules.get(name);
  if (!module) {
    module = files[`../components/backgrounds/${name}.jsx`]();
    modules.set(name, module);
  }
  return module;
}

const scenes = Object.fromEntries(effects.map(name => [
  name, name === "DotGrid" ? DotGrid : lazy(() => loadScene(name)),
]));

export function preloadEffectScene(name: Effect) {
  return name === "DotGrid" ? Promise.resolve() : loadScene(name);
}

function mix(a: string, b: string, amount: number) {
  return "#" + [1, 3, 5].map(i => {
    const from = parseInt(a.slice(i, i + 2), 16);
    const to = parseInt(b.slice(i, i + 2), 16);
    return Math.round(from + (to - from) * amount).toString(16).padStart(2, "0");
  }).join("");
}

// Take the first swatch as the focal color. Fixed-size gradients sample the
// ordered ramp from end to end, including when there is only one swatch.
function sceneProps(name: Effect, dark: boolean, palette: string[]): Props {
  const color = palette[0];
  const paper = dark ? "#10141c" : "#ffffff";
  const light = mix(color, "#ffffff", 0.64);
  const shade = mix(color, "#061027", 0.56);
  const colors = palette.length > 1 ? palette : [color, light, shade];
  // Some shaders truncate their color array. Sample first so the far end
  // of the palette is still represented at each shader's native limit.
  const stops = (limit: number) => colors.length <= limit ? colors :
    Array.from({ length: limit }, (_, i) => colors[Math.round(i * (colors.length - 1) / (limit - 1))]);
  const last = colors[colors.length - 1];
  const mid = colors.length === 2 ? mix(color, last, 0.5) : colors[Math.floor(colors.length / 2)];
  const highlight = mix(mid, "#ffffff", 0.55);
  const theme = dark ? "dark" : "light";
  const shared = { intro: false, lightMode: !dark };
  const gl = { ...shared, dpr: 1 };
  const capped = { ...shared, maxDevicePixelRatio: 1 };
  switch (name) {
    case "DotGrid": return { dotSize: 3, gap: 19, shockRadius: 340, clickShock: true,
      baseColor: mix(paper, last, dark ? 0.46 : 0.22), activeColor: color };
    case "Aurora": return { ...gl, speed: 0.62, height: 0.67, layers: 2, colorStops: stops(5) };
    case "Silk": return { ...gl, scale: 1.38, rotation: 0.36, speed: 2.8, sheen: 0.82, color, sheenColor: last };
    case "Galaxy": return { ...gl, starColors: stops(4), starSize: 1.55, layers: 3, speed: 0.46, rotationSpeed: 0.035 };
    case "GradientBlinds": return { ...gl, angle: 24, noise: 0.08, speed: 0.56, blindCount: 13, blindMinWidth: 16,
      gradientColors: colors, lightColor: highlight };
    case "LineWaves": return { ...shared, maxDevicePixelRatio: 1.5, lineCount: 38, lineWidth: 1.7,
      color1: color, color2: mid, color3: last };
    case "Iridescence": return { color: light, speed: 0.46, resolution: 0.55, detail: 6,
      saturation: dark ? 1.65 : 0.8, brightness: dark ? 0.68 : 1.25 };
    case "LightRays": return { ...capped, raysOrigin: "top-left", raysColor: color, rayLength: 2.5,
      raysSpeed: 0.62, lightSpread: 0.9 };
    case "Waves": return { ...shared, dpr: 1.5, lineColor: color, accentColor: last,
      rotation: -0.5, spacing: 17, lineWidth: 1.4, speed: 0.56 };
    case "ShapeGrid": return { shape: "hexagon", cellSize: 34, dpr: 1.5, lineWidth: 1.2,
      lineColor: color, hoverColor: last, hoverFillColor: mid, speed: 0.2, fade: 0, intro: false };
    case "Beams":
    case "DarkVeil":
    case "Lightning":
    case "PixelSnow":
    case "Plasma":
    case "Radar":
    case "RippleGrid":
    case "Topography": return { ...gl, color };
    case "LiquidChrome": return { ...capped, color };
    case "GradientWaves": return { ...gl, horizonColor: color, waveColor: last, crestColor: highlight };
    case "Heatwave": return { intro: false, dpr: 1, colors, fill: dark ? 0.5 : 0.16 };
    case "LightPillar": return { ...shared, topColor: color, bottomColor: last, resolution: 0.6, mixBlendMode: "normal" };
    case "LightTunnel": return { ...gl, cableColor: color, pulseColor: mid, tunnelColor: last, cableCount: 36 };
    case "Lightfall": return { ...gl, colors, backgroundColor: mix(paper, last, 0.15) };
    case "MagicRings": return { theme, color, colorTwo: last, intro: false, maxDevicePixelRatio: 1 };
    case "Orb": return { intro: false, dpr: 1, colors: [color, mid, last], backgroundColor: paper };
    case "Prism": return { ...gl, colors };
    case "PrismaticBurst": return { ...gl, colors, resolution: 0.65 };
    case "SideRays": return { ...capped, rayColor1: color, rayColor2: last };
    case "SoftAurora": return { ...shared, color1: color, color2: last };
    case "Balatro": return { ...capped, color1: color, color2: last, color3: mix(paper, mid, 0.35) };
    case "ColorBends": return { colors, noise: 0.08 };
    case "Ferrofluid": return { ...gl, colors: [color, mid, last] };
    case "Grainient":
    case "FluxLines":
    case "LineSpiral":
    case "GradientASCII": return { ...gl, colors };
    case "NeonGlyphs": return {
      ...gl, colors: [mix(color, "#8871ff", .32), mix(mid, "#5adcf8", .55),
        mix(last, "#ff72cd", .48), mix(color, "#83ceff", .62)],
      cellSize: 36, depth: 2, tilt: 14, turn: -8, rotation: -6, perspective: 48,
      density: .23, speed: .34, sway: .24, scramble: .26, brightness: dark ? 2.35 : 1.75,
      flicker: .08, trails: .12, glow: dark ? .78 : .45, fade: .33, aberration: .08,
    };
    case "LiquidEther": return { ...capped, colors, resolution: 0.42 };
    case "MoltenMetal": return { ...gl, colors: stops(5), coreColor: highlight };
    case "WebThreads": return { ...gl, colors: stops(6), coreColor: highlight };
    case "PlasmaWave": return { ...gl, colors: [color, last], quality: 0.65 };
    case "SlicedWaves":
    case "Scanner": return { ...gl, color1: color, color2: mid, color3: last };
    case "AeroShards": return { ...gl, shardColor: color, accentColor: last, count: 640 };
    case "Antigravity": return { ...capped, colors, count: 750 };
    case "Ballpit": return { intro: false, dpr: 1, colors, lightColor: highlight, count: 90 };
    case "DotField": return { ...capped, gradientFrom: color, gradientTo: last, glowColor: highlight };
    case "GhostFibers": return { ...gl, glowColor: color, lineColor: mid, secondaryColor: last };
    case "Hyperspeed": return { theme, tailColors: colors, headColors: [...colors].reverse(), poleColors: [mid, color],
      roadColor: mix(paper, last, 0.12), lineColor: mid };
    case "Particles": return { ...shared, particleColors: colors, pixelRatio: 1, particleCount: 700, particleBaseSize: 170 };
    case "PixelBlast": return { ...gl, color, accentColor: last, autoRipple: 0.3 };
    case "FloatingLines": return { ...gl, linesGradient: colors, lineCount: 6 };
    case "MagnetLines": return { intro: false, maxDevicePixelRatio: 1.5, lineColor: color, accentColor: last, idle: true };
    case "MicroSlats": return { intro: false, color, glintColor: highlight, backgroundColor: paper };
    case "PatternWaves": return { intro: false, color, backgroundColor: paper };
    case "ShapeWaves": return { intro: false, color, hoverColor: last, backgroundColor: paper, brightness: 0.75 };
    case "Threads": return { color, accentColor: last, lineCount: 56 };
    case "AcidSquares": return { ...gl, color: mix(paper, mid, 0.1), accentColor: color, secondaryColor: last };
    case "CRTWarp": return { ...gl, color, backgroundColor: mix(paper, last, 0.1) };
    case "Dither": return { intro: false, dpr: 1, waveColor: color, backgroundColor: paper, palette: [paper, ...colors] };
    case "EvilEye": return { lightMode: !dark, eyeColor: color, backgroundColor: paper };
    case "FaultyTerminal": return { dpr: 1, lightMode: !dark, tint: color, pageLoadAnimation: false, flickerAmount: 0 };
    case "GridMotion": return { theme, rows: 6, gap: 8, dim: 0.1, tileColor: paper, textColor: color,
      items: colors.map((swatch, i) => <span key={i} style={{ width: "100%", height: "100%",
        background: `linear-gradient(${i * 45}deg, ${swatch}, ${colors[(i + 1) % colors.length]})` }} />) };
    case "GridScan": return { ...gl, linesColor: mix(paper, last, 0.55), scanColor: color };
    case "HoloMosaic": return { ...gl, color: mix(paper, last, 0.1), metalColor: color };
    case "LetterGlitch": return { ...gl, glitchColors: colors, baseColor: color, baseOpacity: 0.36, backgroundColor: paper };
  }
}

// At maximum strength, remove extra defocus and downsampling without
// changing the underlying animation or its palette.
function sharpSettings(name: Effect): Props {
  switch (name) {
    case "AeroShards": return { depthOfField: 0 };
    case "Beams":
    case "DarkVeil":
    case "Plasma":
    case "PlasmaWave": return { quality: 1 };
    case "GradientWaves": return { quality: "high" };
    case "Iridescence":
    case "Prism":
    case "PrismaticBurst":
    case "LiquidEther": return { resolution: 1 };
    case "LightPillar": return { resolution: 1, bloom: 0 };
    case "Lightfall": return { bloom: 0, backgroundGlow: 0 };
    case "LightRays": return { fullResolution: true };
    case "Balatro": return { pixelSize: 0 };
    case "LineSpiral":
    case "SlicedWaves": return { blur: 0 };
    case "LiquidChrome": return { roughness: 0 };
    case "CRTWarp": return { bloom: 0 };
    case "Hyperspeed": return { glow: 0 };
    case "GridMotion": return { dim: 0, fade: 0 };
    case "PatternWaves": return { fade: "none" };
    case "MagnetLines":
    case "RippleGrid":
    case "ShapeWaves": return { fade: 0 };
    default: return {};
  }
}

// High-resolution Apple scenes keep the registry's own depth of field, glow and openings.
function cinematicSettings(name: Effect): Props {
  switch (name) {
    case "AeroShards": return { count: 1300 };
    case "Antigravity": return { count: 1500 };
    case "Ballpit": return { count: 200 };
    case "Beams":
    case "DarkVeil":
    case "Plasma":
    case "PlasmaWave": return { quality: 1 };
    case "GradientWaves": return { quality: "high" };
    case "Iridescence":
    case "LightPillar":
    case "LiquidEther":
    case "Prism":
    case "PrismaticBurst": return { resolution: 1 };
    case "LightRays": return { fullResolution: true };
    case "FaultyTerminal": return { pageLoadAnimation: true };
    default: return {};
  }
}

export function EffectScene({ name, dark, colors, full, thumbnail, cinematic, maxDevicePixelRatio, onError }: {
  name: Effect; dark: boolean; colors: string[]; full?: boolean; thumbnail?: boolean;
  cinematic?: boolean; maxDevicePixelRatio?: number; onError?: () => void;
}) {
  const Scene = scenes[name];
  const props = useMemo(() => {
    const base = sceneProps(name, dark, colors);
    if (!full && !thumbnail && maxDevicePixelRatio === undefined) return base;
    const original = Number(base.maxDevicePixelRatio ?? base.pixelRatio ?? base.dpr ?? window.devicePixelRatio);
    const ceiling = full ? window.devicePixelRatio : original;
    const ratio = thumbnail ? 1 : renderRatio(window.innerWidth, window.innerHeight,
      Math.min(ceiling, maxDevicePixelRatio ?? ceiling), 2);
    if ("maxDevicePixelRatio" in base) base.maxDevicePixelRatio = ratio;
    else if ("pixelRatio" in base) base.pixelRatio = ratio;
    else base.dpr = ratio;
    if (thumbnail && name === "GridMotion") base.intro = false;
    if (thumbnail && name === "Hyperspeed") base.glow = 0;
    if (thumbnail && name === "LiquidEther") base.seedFlow = true;
    if (thumbnail && name === "DotGrid") Object.assign(base, { dotSize: 4, gap: 12, autoPulse: true });
    if (thumbnail && name === "DotField") Object.assign(base, { waveAmplitude: 9, sparkle: true });
    if (thumbnail && name === "PatternWaves") Object.assign(base, { fade: "none", markSize: 2.8 });
    if (cinematic) {
      if (name !== "NeonGlyphs") delete base.intro;
      return { ...base, ...cinematicSettings(name) };
    }
    return full ? { ...base, ...sharpSettings(name) } : base;
  }, [name, dark, colors, full, thumbnail, cinematic, maxDevicePixelRatio]);
  return name === "AeroShards" || name === "ShapeWaves" || name === "LiquidEther"
    ? <Scene {...props} onError={onError} />
    : <Scene {...props} />;
}
