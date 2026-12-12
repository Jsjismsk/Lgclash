import { t } from "@/locale";

// React Bits Backgrounds, grouped for browsing. Keep the original ten together.
export const collections = [
  {
    get label() { return t("精选", "Featured"); },
    items: ["DotGrid", "Aurora", "Silk", "Galaxy", "GradientBlinds", "LineWaves", "Iridescence", "LightRays", "Waves", "ShapeGrid"],
  },
  {
    get label() { return t("光影", "Light"); },
    items: ["Beams", "DarkVeil", "GradientWaves", "Heatwave", "LightPillar", "LightTunnel", "Lightfall", "Lightning", "MagicRings", "Orb", "Prism", "PrismaticBurst", "SideRays", "SoftAurora"],
  },
  {
    get label() { return t("流体", "Fluid"); },
    items: ["Balatro", "ColorBends", "Ferrofluid", "Grainient", "LiquidChrome", "LiquidEther", "MoltenMetal", "Plasma", "PlasmaWave", "SlicedWaves"],
  },
  {
    get label() { return t("粒子", "Particles"); },
    items: ["AeroShards", "Antigravity", "Ballpit", "DotField", "GhostFibers", "Hyperspeed", "Particles", "PixelSnow", "PixelBlast", "WebThreads"],
  },
  {
    get label() { return t("线条", "Lines"); },
    items: ["FloatingLines", "FluxLines", "LineSpiral", "MagnetLines", "MicroSlats", "PatternWaves", "RippleGrid", "ShapeWaves", "Threads", "Topography"],
  },
  {
    get label() { return t("数字", "Digital"); },
    items: ["AcidSquares", "CRTWarp", "Dither", "EvilEye", "FaultyTerminal", "GradientASCII", "GridMotion", "GridScan", "HoloMosaic", "LetterGlitch", "NeonGlyphs", "Radar", "Scanner"],
  },
] as const;
export type Effect = (typeof collections)[number]["items"][number];
export type Background = Effect | "solid" | "photo";
export const effects: Effect[] = collections.flatMap<Effect>(group => group.items);

const names: Record<Effect, string> = {
  DotGrid: "点阵",
  Aurora: "极光",
  Silk: "丝绸",
  Galaxy: "星河",
  GradientBlinds: "光栅",
  LineWaves: "流弦",
  Iridescence: "虹彩",
  LightRays: "晨光",
  Waves: "波纹",
  ShapeGrid: "蜂巢",
  Beams: "光柱",
  DarkVeil: "夜幕",
  GradientWaves: "彩浪",
  Heatwave: "热浪",
  LightPillar: "光棱",
  LightTunnel: "光隧",
  Lightfall: "流光",
  Lightning: "闪电",
  MagicRings: "光环",
  Orb: "光球",
  Prism: "棱镜",
  PrismaticBurst: "光爆",
  SideRays: "侧光",
  SoftAurora: "柔光",
  Balatro: "旋涡",
  ColorBends: "色带",
  Ferrofluid: "磁流体",
  Grainient: "颗粒渐变",
  LiquidChrome: "液态铬",
  LiquidEther: "流体",
  MoltenMetal: "熔金",
  Plasma: "等离子",
  PlasmaWave: "电浆波",
  SlicedWaves: "切片波",
  AeroShards: "玻璃碎片",
  Antigravity: "反重力",
  Ballpit: "弹球",
  DotField: "星点",
  GhostFibers: "光纤",
  Hyperspeed: "超速",
  Particles: "粒子",
  PixelSnow: "像素雪",
  PixelBlast: "像素爆破",
  WebThreads: "丝网",
  FloatingLines: "浮线",
  FluxLines: "磁力线",
  LineSpiral: "螺旋",
  MagnetLines: "磁针",
  MicroSlats: "微光栅",
  PatternWaves: "织纹",
  RippleGrid: "涟漪",
  ShapeWaves: "几何波",
  Threads: "纤丝",
  Topography: "等高线",
  AcidSquares: "霓虹方块",
  CRTWarp: "显像管",
  Dither: "抖色",
  EvilEye: "焰眼",
  FaultyTerminal: "终端",
  GradientASCII: "字符渐变",
  GridMotion: "滑动色块",
  GridScan: "扫描网格",
  HoloMosaic: "全息拼片",
  LetterGlitch: "故障字符",
  NeonGlyphs: "霓虹符文",
  Radar: "雷达",
  Scanner: "扫描仪",
};

export function backgroundName(name: Background) {
  if (name === "solid") return t("纯色", "Solid");
  if (name === "photo") return t("相册图片", "Photo");
  return t(names[name], name.replace(/([a-z])([A-Z])|([A-Z])([A-Z][a-z])/g, "$1$3 $2$4"));
}
