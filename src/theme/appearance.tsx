import { migrateBackground } from "./backgroundCatalog";
import {useDaylight} from "../experience/useDaylight";
import { useFrameBudget } from "../experience/useFrameBudget";
import { t } from "@/locale";
import {
  createContext, useCallback, useContext, useEffect, useLayoutEffect, useState, type ReactNode,
} from "react";
import { android, request } from "@/proxy";
import { defaultColors, paletteRoles, readColors, readableColor, readRoles, type RoleColors } from "./palette";
import { effects, type Background } from "./catalog";
import { fontScale, isFontScale, isTypeface, useTypography, type Typeface } from "./fonts";
import { defaultGlassTransparency, isGlassTransparency } from "./glass";
import { loadWallpaper, removeWallpaper, saveWallpaper } from "./wallpaper";
import { graphicsSupport, normalizeGraphicsAcceleration, renderingMode, type GraphicsAcceleration } from "./graphics";
import "./glass.css";

export type Mode = "system" | "light" | "dark";
type Preference = {
  mode: Mode;
  font: Typeface;
  fontScale: number;
  colors: string[];
  roles: RoleColors;
  background: Background;
  intensity: number;
  glassTransparency: number;
  motion: boolean;
  graphicsAcceleration: GraphicsAcceleration;
};

const defaults: Preference = {
  graphicsAcceleration: "auto",
  font: "system", fontScale: fontScale.initial,
  glassTransparency: defaultGlassTransparency,
  mode: "system", colors: defaultColors, roles:readRoles(null,defaultColors), background: "DotGrid", intensity: 70, motion: true,
};
const scheme = matchMedia("(prefers-color-scheme: dark)");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");

function readSettings(): Preference {
  try {
    const saved = JSON.parse(localStorage.getItem("appearance") ?? "{}");
    saved.background=migrateBackground(saved.background);
    const colors = readColors(saved.colors, saved.accent);
    return {
      font: isTypeface(saved.font) ? saved.font : defaults.font,
      fontScale: isFontScale(saved.fontScale) ? saved.fontScale : defaults.fontScale,
      mode: ["system", "dark", "light"].includes(saved.mode) ? saved.mode : defaults.mode,
      background: [...effects, "solid", "photo"].includes(saved.background) ? saved.background : defaults.background,
      colors, roles:readRoles(saved.roles,colors),
      intensity: Number.isFinite(saved.intensity) ? Math.min(100, Math.max(10, saved.intensity)) : defaults.intensity,
      glassTransparency: isGlassTransparency(saved.glassTransparency) ? saved.glassTransparency : defaults.glassTransparency,
      motion: saved.motion !== false,
      graphicsAcceleration: normalizeGraphicsAcceleration(saved.graphicsAcceleration),
    };
  } catch {
    return defaults;
  }
}

function useSettings() {
  const [prefs, setPrefs] = useState(readSettings);
  const fontFailed = useTypography(prefs.font, prefs.fontScale);
  const [accelerated, setAccelerated] = useState<boolean>();
  const [support] = useState(graphicsSupport);
  const budget = useFrameBudget(prefs.graphicsAcceleration==="auto" && support==="available" && accelerated!==false);
  const graphics = accelerated === false || budget==="still" ? "static" : renderingMode(prefs.graphicsAcceleration, support);
  const [deviceDark, setDeviceDark] = useState(scheme.matches);
  const [reduceMotion, setReduced] = useState(reduced.matches);
  const [photo, setPhoto] = useState<string>();
  const [pending, setPending] = useState(true);
  const [error, setError] = useState("");
  const activeMode = useDaylight() ?? prefs.mode;
  const dark = activeMode === "system" ? deviceDark : activeMode === "dark";
  const ink = readableColor(prefs.colors[0], dark);
  const update = useCallback((next: Partial<Preference>) => setPrefs(prev => ({ ...prev, ...next })), []);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", dark);
    root.dataset.theme = dark ? "dark" : "light";
    root.style.setProperty("--color-accent", ink);
    const [main, accent, warm, glow, cool, blue, base] = paletteRoles(prefs.colors,prefs.roles);
    root.style.setProperty("--accent-fill", readableColor(main, false));
    root.style.setProperty("--color-secondary", readableColor(accent, dark));
    root.style.setProperty("--color-upload", readableColor(warm, dark));
    root.style.setProperty("--glass-light", glow);
    root.style.setProperty("--glass-cool", cool);
    root.style.setProperty("--color-download", readableColor(blue, dark));
    root.style.setProperty("--color-deep", readableColor(base, dark));
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#10141c" : "#ffffff");
  }, [dark, ink, prefs.colors, prefs.roles]);

  useLayoutEffect(() => {
    // The glass engine watches root theme changes. Compositing an existing
    // surface needs no new lighting pass or backdrop snapshot while dragging.
    document.body.style.setProperty("--glass-surface-alpha", String((100 - prefs.glassTransparency) / 100));
  }, [prefs.glassTransparency]);

  useEffect(() => {
    try { localStorage.setItem("appearance", JSON.stringify(prefs)); }
    catch { setError(t("本机存储不可用，主题仅在本次打开时生效。", "Storage is unavailable. Changes will last until you close the app.")); }
  }, [prefs]);

  useEffect(() => {
    let active = true;
    const sync = () => {
      if (document.hidden) return;
      if (!android) return setDeviceDark(scheme.matches);
      void request<{ dark: boolean; hardwareAccelerated?: boolean }>({ action: "setAppearance", mode: activeMode })
        .then(result => {
          if (active && typeof result.hardwareAccelerated === "boolean") setAccelerated(result.hardwareAccelerated);
          if (active && activeMode === "system" && typeof result.dark === "boolean") setDeviceDark(result.dark);
        })
        .catch(() => { if (active) setDeviceDark(scheme.matches); });
    };
    const onNativeChange = (event: Event) => {
      const next = (event as CustomEvent).detail?.dark;
      if (activeMode === "system" && typeof next === "boolean") setDeviceDark(next);
    };
    const onMotion = () => setReduced(reduced.matches);
    sync();
    scheme.addEventListener("change", sync);
    reduced.addEventListener("change", onMotion);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("appearancechange", onNativeChange);
    return () => {
      active = false;
      scheme.removeEventListener("change", sync);
      reduced.removeEventListener("change", onMotion);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("appearancechange", onNativeChange);
    };
  }, [activeMode]);

  useEffect(() => {
    let active = true;
    void loadWallpaper().then(blob => {
      if (!active) return;
      if (blob) setPhoto(URL.createObjectURL(blob));
      else setPrefs(prev => prev.background === "photo" ? { ...prev, background: defaults.background } : prev);
    }).catch(() => {
      if (active) setError(t("无法读取本地背景图片。", "Could not load the background image."));
    }).finally(() => { if (active) setPending(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);

  async function setWallpaper(file: File | null) {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const blob = file ? await saveWallpaper(file) : await removeWallpaper();
      setPhoto(blob ? URL.createObjectURL(blob) : undefined);
      setPrefs(prev => ({
        ...prev, background: blob ? "photo" : prev.background === "photo" ? defaults.background : prev.background,
      }));
    } catch (cause) {
      setError(cause instanceof Error && !(cause instanceof DOMException)
        ? cause.message : t("无法保存背景，请检查可用空间后重试。", "Could not save the background. Check available storage and try again."));
    } finally {
      setPending(false);
    }
  }

  return {
    prefs, update, dark, ink, reduceMotion, budget, graphics, accelerated, support, fontFailed, photo, pending, setWallpaper, error,
    reset: () => { setPrefs(defaults); setError(""); },
  };
}

const Appearance = createContext<ReturnType<typeof useSettings> | null>(null);
export function AppearanceProvider({ children }: { children: ReactNode }) {
  const value = useSettings();
  return <Appearance.Provider value={value}>{children}</Appearance.Provider>;
}
export function useAppearance() {
  const value = useContext(Appearance);
  if (!value) throw new Error("AppearanceProvider is missing");
  return value;
}
