import { readRoles } from "./theme/palette";
import { migrateBackground } from "./theme/backgroundCatalog";
import {hours,shelf,readHours,readLooks} from "./experience/lookbook";
import { decodeGallery,galleryKey } from "./experience/galleryState";
import { colorShelves } from "./experience/colorBook";
import { appearanceKey,decodeVisual,readVisual } from "./experience/preferences";
import { haloSettings } from "./experience/orbitModel";
import { readMotionSettings } from "./experience/rhythm";
import { intervals } from "@/proxy";
import { language } from "@/locale";
import { effects } from "@/theme/catalog";
import { fontScale as scale, isFontScale, isTypeface } from "@/theme/fonts";
import { normalizeGraphicsAcceleration } from "@/theme/graphics";
import {modeKey,slideMode} from "./theme/slideMode";
import { isHex } from "@/theme/palette";
import { defaultGlassTransparency, isGlassTransparency } from "@/theme/glass";

// Only these preferences cross the backup boundary. No arbitrary storage
// keys, photo blobs, activity records or transient WebView state.
export function collectPreferences(appearance: object) {
  return JSON.stringify({
    appearance,
    traffic: localStorage.getItem("traffic") ?? "on",
    interval: localStorage.getItem("interval") ?? "1000",
    language: language(),
    motion: localStorage.getItem("motion") ?? "on",
    hours:readHours(localStorage.getItem(hours)),
    shelvesOfLooks:readLooks(localStorage.getItem(shelf)),
    gallery:decodeGallery(localStorage.getItem(galleryKey)),
    shelves:colorShelves(localStorage.getItem("lg.visual.colors")),
    visual:readVisual(localStorage.getItem(appearanceKey)),
    halo:haloSettings(localStorage.getItem("lg.visual.halo")),
    rhythm:readMotionSettings(localStorage.getItem("lg.visual.rhythm")),
    slideStyle:slideMode(localStorage.getItem(modeKey)),
    tapToConnect: localStorage.getItem("tapToConnect") ?? "off",
  });
}

export function parsePreferences(json: string) {
  const prefs = JSON.parse(json);
  const { appearance, traffic, interval, language, motion, tapToConnect = "off" } = prefs;
  // Backups from before 0.1.21 lack typography fields.
  const background=migrateBackground(appearance.background);
  const { mode, colors, intensity, font = "system", fontScale = scale.initial } = appearance;
  const { glassTransparency = defaultGlassTransparency } = appearance;
  const graphicsAcceleration = normalizeGraphicsAcceleration(appearance.graphicsAcceleration);
  const toggle = (value: unknown) => value === "on" || value === "off";
  if (!toggle(traffic) || !toggle(motion) || !toggle(tapToConnect) || !intervals.some(item => item.value === interval)
    || !["system", "zh", "en"].includes(language) || !["system", "light", "dark"].includes(mode)
    || ![...effects, "solid", "photo"].includes(background) || !Array.isArray(colors)
    || colors.length < 1 || colors.length > 7 || !colors.every(isHex)
    || !isTypeface(font) || !isFontScale(fontScale)
    || !isGlassTransparency(glassTransparency)
    || !Number.isFinite(intensity) || intensity < 10 || intensity > 100
    || typeof appearance.motion !== "boolean") throw new Error("invalid backup settings");
  return {
    appearance: JSON.stringify({ mode, colors, roles:readRoles(appearance.roles,colors), background, intensity, glassTransparency, font, fontScale, graphicsAcceleration, motion: appearance.motion }),
    traffic, interval, language, motion, tapToConnect,
    [modeKey]:slideMode(prefs.slideStyle),
    [hours]:JSON.stringify(readHours(JSON.stringify(prefs.hours??{}))),
    [shelf]:JSON.stringify(readLooks(JSON.stringify(prefs.shelvesOfLooks??[]))),
    [galleryKey]:JSON.stringify(decodeGallery(JSON.stringify(prefs.gallery ?? {}))),
    "lg.visual.colors":JSON.stringify(colorShelves(JSON.stringify(prefs.shelves ?? []))),
    [appearanceKey]:JSON.stringify(decodeVisual(prefs.visual)),
    "lg.visual.halo":JSON.stringify(haloSettings(JSON.stringify(prefs.halo ?? {}))),
    "lg.visual.rhythm":JSON.stringify(readMotionSettings(JSON.stringify(prefs.rhythm ?? {}))),
  } satisfies Record<string, string>;
}

// Commit the native index last. Roll back the original raw values (including
// missing keys) if storage, validation or the final native write fails.
export async function applyPreferences(values: ReturnType<typeof parsePreferences>, commit: () => Promise<unknown>) {
  const before = new Map<string, string | null>();
  try {
    for (const [key, value] of Object.entries(values)) {
      const old = localStorage.getItem(key);
      if (old === value) continue;
      localStorage.setItem(key, value);
      before.set(key, old);
    }
    await commit();
  } catch (error) {
    for (const [key, old] of Array.from(before).reverse()) {
      if (old === null) localStorage.removeItem(key);
      else localStorage.setItem(key, old);
    }
    throw error;
  }
}
