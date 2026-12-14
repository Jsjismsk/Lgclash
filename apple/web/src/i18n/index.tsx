import { createContext, useContext, useLayoutEffect, type ReactNode } from "react"

export type Language = "zh-CN" | "en"
export type Translate = (chinese: string, english: string) => string

export function normalizeLanguage(value: unknown): Language {
  return value === "en" ? "en" : "zh-CN"
}

export function translate(language: Language, chinese: string, english: string): string {
  return language === "en" ? english : chinese
}

export function currentLanguage(): Language {
  return typeof document === "undefined" ? "zh-CN" : normalizeLanguage(document.documentElement.lang)
}

export function translateCurrent(chinese: string, english: string): string {
  return translate(currentLanguage(), chinese, english)
}

const chinese = { language: "zh-CN" as const, t: (value: string) => value }
const english = { language: "en" as const, t: (_: string, value: string) => value }
const LanguageContext = createContext<{ language: Language; t: Translate }>(chinese)

export function I18nProvider({ language, children }: { language: Language; children: ReactNode }) {
  useLayoutEffect(() => {
    document.documentElement.lang = language
  }, [language])

  return <LanguageContext.Provider value={language === "en" ? english : chinese}>{children}</LanguageContext.Provider>
}

export function useI18n() {
  return useContext(LanguageContext)
}
