import { t } from "@/locale";
import { lazy, type ComponentType } from "react";
import DotGrid from "@/components/DotGrid";

export const backgrounds = {
  get DotGrid() { return t("点阵", "Dot grid"); },
  get Aurora() { return t("极光", "Aurora"); },
  get Silk() { return t("丝绸", "Silk"); },
  get Galaxy() { return t("星河", "Galaxy"); },
  get GradientBlinds() { return t("光栅", "Blinds"); },
  get LineWaves() { return t("流弦", "Stripes"); },
  get Iridescence() { return t("虹彩", "Prism"); },
  get LightRays() { return t("晨光", "Rays"); },
  get Waves() { return t("波纹", "Waves"); },
  get ShapeGrid() { return t("蜂巢", "Hex grid"); },
} as const;
export type Effect = keyof typeof backgrounds;
export type Background = Effect | "solid" | "photo";
export const effects = Object.keys(backgrounds) as Effect[];

// Each official registry component and its CSS are a separate, local Vite chunk.
const files = import.meta.glob<{ default: ComponentType<Record<string, unknown>> }>(
  "../components/backgrounds/*.jsx",
);
const load = (name: Exclude<Effect, "DotGrid">) => lazy(files[`../components/backgrounds/${name}.jsx`]);
const Aurora = load("Aurora");
const Silk = load("Silk");
const Galaxy = load("Galaxy");
const GradientBlinds = load("GradientBlinds");
const LineWaves = load("LineWaves");
const Iridescence = load("Iridescence");
const LightRays = load("LightRays");
const Waves = load("Waves");
const ShapeGrid = load("ShapeGrid");

export function EffectScene({ name, dark, accent }: { name: Effect; dark: boolean; accent: string }) {
  // Cap fragment work on high-density phones. Line art gets the finer raster.
  const shared = { intro: false, lightMode: !dark };
  switch (name) {
    case "DotGrid":
      return <DotGrid dotSize={3} gap={19} shockRadius={340} clickShock
        baseColor={dark ? "#354256" : "#cdd7e6"}
        activeColor={accent} />;
    case "Aurora":
      return <Aurora {...shared} dpr={1} speed={0.62} height={0.67} layers={2}
        colorStops={["#7043ff", "#26dbcf", "#4571fa", "#ed77da"]} />;
    case "Silk":
      return <Silk {...shared} dpr={1} color="#8470ef" sheenColor="#efb5fa"
        scale={1.38} rotation={0.36} speed={2.8} sheen={0.82} />;
    case "Galaxy":
      return <Galaxy {...shared} dpr={1} starColors={["#739eff", "#ecbaff", "#66e8ef"]}
        starSize={1.55} layers={3} speed={0.46} rotationSpeed={0.035} />;
    case "GradientBlinds":
      return <GradientBlinds {...shared} dpr={1} angle={24} noise={0.08} speed={0.56}
        blindCount={13} blindMinWidth={16} gradientColors={["#1276bc", "#47bcda", "#ec9897", "#ffc775"]} />;
    case "LineWaves":
      return <LineWaves {...shared} maxDevicePixelRatio={1.5} lineCount={38}
        lineWidth={1.7} color1="#36cfb9" color2="#7f82fc" color3="#72c8ec" />;
    case "Iridescence":
      return <Iridescence speed={0.46} resolution={0.55} detail={6}
        saturation={dark ? 1.65 : 0.8} brightness={dark ? 0.68 : 1.25} />;
    case "LightRays":
      return <LightRays {...shared} maxDevicePixelRatio={1} raysOrigin="top-left"
        raysColor="#ffb062" rayLength={2.5} raysSpeed={0.62} lightSpread={0.9} />;
    case "Waves":
      return <Waves {...shared} dpr={1.5} lineColor={dark ? "#4fd9d2" : "#078878"}
        accentColor={accent} rotation={-0.5} spacing={17} lineWidth={1.4} speed={0.56} />;
    case "ShapeGrid":
      return <ShapeGrid shape="hexagon" cellSize={34} dpr={1.5} lineWidth={1.2}
        lineColor={dark ? "#899fea" : "#576fca"} hoverColor={accent} speed={0.2} fade={0} intro={false} />;
  }
}
