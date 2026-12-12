import {
  createContext, useContext, useEffect, useLayoutEffect, useState, type ReactNode,
} from "react";
import { android, request } from "@/proxy";
import { effects, type Background } from "./effects";
import { loadWallpaper, removeWallpaper, saveWallpaper } from "./wallpaper";

export type Mode = "system" | "light" | "dark";
type Preference = {
  mode: Mode;
  accent: string;
  background: Background;
  intensity: number;
  motion: boolean;
};

const defaults: Preference = {
  mode: "system", accent: "#3356ae", background: "DotGrid", intensity: 70, motion: true,
};
const scheme = matchMedia("(prefers-color-scheme: dark)");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
export const isHex = (value: unknown): value is string =>
  typeof value === "string" && /^#[a-f\d]{6}$/i.test(value);

function readSettings(): Preference {
  try {
    const saved = JSON.parse(localStorage.getItem("appearance") ?? "{}");
    return {
      mode: ["system", "dark", "light"].includes(saved.mode) ? saved.mode : defaults.mode,
      background: [...effects, "solid", "photo"].includes(saved.background) ? saved.background : defaults.background,
      accent: isHex(saved.accent) ? saved.accent.toLowerCase() : defaults.accent,
      intensity: Number.isFinite(saved.intensity) ? Math.min(100, Math.max(10, saved.intensity)) : defaults.intensity,
      motion: saved.motion !== false,
    };
  } catch {
    return defaults;
  }
}

// Preserve the user's hue while keeping small labels readable on tinted glass.
function readableColor(hex: string, dark: boolean) {
  const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  for (let step = 0; step <= 20; step++) {
    const adjusted = rgb.map(n => Math.round(n + ((dark ? 255 : 0) - n) * step / 20));
    const [r, g, b] = adjusted.map(n => n <= 10 ? n / 3294.6 : ((n / 255 + 0.055) / 1.055) ** 2.4);
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (dark ? y >= 0.48 : y <= 0.12) {
      return "#" + adjusted.map(n => n.toString(16).padStart(2, "0")).join("");
    }
  }
  return hex;
}

function useSettings() {
  const [prefs, setPrefs] = useState(readSettings);
  const [deviceDark, setDeviceDark] = useState(scheme.matches);
  const [reduceMotion, setReduced] = useState(reduced.matches);
  const [photo, setPhoto] = useState<string>();
  const [pending, setPending] = useState(true);
  const [error, setError] = useState("");
  const dark = prefs.mode === "system" ? deviceDark : prefs.mode === "dark";
  const ink = readableColor(prefs.accent, dark);
  const update = (next: Partial<Preference>) => setPrefs(prev => ({ ...prev, ...next }));

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", dark);
    root.dataset.theme = dark ? "dark" : "light";
    root.style.setProperty("--color-accent", ink);
    root.style.setProperty("--accent-fill", readableColor(prefs.accent, false));
    root.toggleAttribute("data-custom-accent", prefs.accent !== defaults.accent);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#10141c" : "#ffffff");
  }, [dark, ink, prefs.accent]);

  useEffect(() => {
    try { localStorage.setItem("appearance", JSON.stringify(prefs)); }
    catch { setError("本机存储不可用，主题仅在本次打开时生效。"); }
  }, [prefs]);

  useEffect(() => {
    let active = true;
    const sync = () => {
      if (document.hidden) return;
      if (!android) return setDeviceDark(scheme.matches);
      void request<{ dark: boolean }>({ action: "setAppearance", mode: prefs.mode })
        .then(result => {
          if (active && prefs.mode === "system" && typeof result.dark === "boolean") setDeviceDark(result.dark);
        })
        .catch(() => { if (active) setDeviceDark(scheme.matches); });
    };
    const onNativeChange = (event: Event) => {
      const next = (event as CustomEvent).detail?.dark;
      if (prefs.mode === "system" && typeof next === "boolean") setDeviceDark(next);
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
  }, [prefs.mode]);

  useEffect(() => {
    let active = true;
    void loadWallpaper().then(blob => {
      if (!active) return;
      if (blob) setPhoto(URL.createObjectURL(blob));
      else setPrefs(prev => prev.background === "photo" ? { ...prev, background: defaults.background } : prev);
    }).catch(() => {
      if (active) setError("无法读取本地背景图片。");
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
        ? cause.message : "无法保存背景，请检查可用空间后重试。");
    } finally {
      setPending(false);
    }
  }

  return {
    prefs, update, dark, ink, reduceMotion, photo, pending, setWallpaper, error,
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
