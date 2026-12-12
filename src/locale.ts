import { useSyncExternalStore } from "react";

export type Language = "zh" | "en" | "system";
export function language(): Language {
  const value = localStorage.getItem("language");
  return value === "en" || value === "system" ? value : "zh";
}

const resolve = () => {
  const mode = language();
  return mode === "system" ? navigator.language.startsWith("zh") ? "zh" : "en" : mode;
};
let active = resolve();

export function t(zh: string, en: string) {
  return active === "zh" ? zh : en;
}

function subscribe(refresh: () => void) {
  const update = () => {
    active = resolve();
    refresh();
  };
  window.addEventListener("languagechange", update);
  return () => window.removeEventListener("languagechange", update);
}

export function useLocale() {
  return useSyncExternalStore(subscribe, () => language() + "-" + active);
}

export function chooseLanguage(mode: Language) {
  localStorage.setItem("language", mode);
  window.dispatchEvent(new Event("languagechange"));
}
