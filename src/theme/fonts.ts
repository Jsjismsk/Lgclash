import { useEffect, useLayoutEffect, useState } from "react";
import { t } from "@/locale";

const names = {
  system: ["系统默认", "System default"],
  sans: ["Noto 黑体", "Noto Sans SC"],
  serif: ["Noto 宋体", "Noto Serif SC"],
  round: ["资源圆体", "Resource Han Rounded"],
  glow: ["未来荧黑", "Glow Sans"],
  maple: ["Maple Mono", "Maple Mono CN"],
  kai: ["文楷", "WenKai"],
  marker: ["霞鹜漫黑", "LXGW Marker Gothic"],
  slant: ["窄斜黑体", "Oblique Sans"],
  xiao: ["站酷小薇", "ZCOOL XiaoWei"],
  butter: ["站酷庆科黄油", "ZCOOL QingKe HuangYou"],
  happy: ["站酷快乐", "ZCOOL KuaiLe"],
  pixel: ["缝合像素", "Fusion Pixel"],
  brush: ["马善政楷书", "Ma Shan Zheng"],
  pen: ["龙藏体", "Long Cang"],
  ink: ["钟齐志莽行书", "Zhi Mang Xing"],
} as const;
export type Typeface = keyof typeof names;
export const typefaces = Object.keys(names) as Typeface[];
export const fontName = (id: Typeface) => t(names[id][0], names[id][1]);
export const isTypeface = (id: unknown): id is Typeface =>
  typeof id === "string" && Object.prototype.hasOwnProperty.call(names, id);

export const fontScale = { min: 85, max: 130, step: 5, initial: 100 };
export const isFontScale = (value: unknown): value is number =>
  typeof value === "number" && value >= fontScale.min && value <= fontScale.max && value % fontScale.step === 0;

// Eagerly resolve URLs only. Each font stays in its own local asset, including
// the small specimens used by the picker. The system option needs no asset.
const files = import.meta.glob<string>("../assets/fonts/*.woff2", {
  eager: true, query: "?url&no-inline", import: "default",
});

function face(id: string) {
  return new FontFace(`Lscla-${id}`, `url("${files[`../assets/fonts/${id}.woff2`]}") format("woff2")`);
}

export const sampleFamily = (id: Typeface) =>
  id === "system" ? "var(--font-system)" : `"Lscla-${id}-sample", var(--font-system)`;

export function useFontSamples(open: boolean) {
  const [samples] = useState(() => typefaces.filter(id => id !== "system").map(id => face(id + "-sample")));
  // Warm the small specimens during idle time on the theme page only.
  useEffect(() => {
    if (typeof requestIdleCallback !== "function") return;
    const idle = requestIdleCallback(() => {
      void Promise.allSettled(samples.map(sample => sample.load()));
    });
    return () => cancelIdleCallback(idle);
  }, [samples]);

  useLayoutEffect(() => {
    if (!open) return;
    samples.forEach(sample => document.fonts.add(sample));
    return () => samples.forEach(sample => document.fonts.delete(sample));
  }, [open, samples]);
}

// Swap only after decoding has finished. Ignore late completions when a second
// selection, backup restore or reset supersedes an in-flight font request.
export function useTypography(id: Typeface, scale: number) {
  const [active, setActive] = useState<FontFace>();
  const [failed, setFailed] = useState<Typeface>();
  useLayoutEffect(() => {
    setFailed(undefined);
    if (id === "system") {
      setActive(undefined);
      return;
    }
    let current = true;
    face(id).load().then(font => {
      if (current) setActive(font);
    }).catch(() => {
      if (!current) return;
      setActive(undefined);
      setFailed(id);
    });
    return () => { current = false; };
  }, [id]);

  useLayoutEffect(() => {
    const root = document.documentElement;
    if (active) {
      document.fonts.add(active);
      root.style.setProperty("--app-font", `"${active.family}", var(--font-system)`);
    } else {
      root.style.removeProperty("--app-font");
    }
    return () => { if (active) document.fonts.delete(active); };
  }, [active]);

  useLayoutEffect(() => {
    document.documentElement.style.setProperty("--font-scale", String(scale / 100));
  }, [scale]);

  return failed === id;
}
