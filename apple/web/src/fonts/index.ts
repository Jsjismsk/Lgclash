import { useLayoutEffect } from "react"
import "./fonts.css"

const groups = [
  { name: ["中文", "Chinese"], fonts: [
    ["noto-sans-sc", "Noto Sans SC", "Noto 黑体"],
    ["noto-serif-sc", "Noto Serif SC", "Noto 宋体"],
    ["ma-shan-zheng", "Ma Shan Zheng", "马善政楷书"],
    ["zcool-xiaowei", "ZCOOL XiaoWei", "站酷小薇体"],
    ["zcool-kuaile", "ZCOOL KuaiLe", "站酷快乐体"],
    ["zcool-qingke-huangyou", "ZCOOL QingKe HuangYou", "站酷庆科黄油体"],
    ["long-cang", "Long Cang", "龙藏体"],
    ["zhi-mang-xing", "Zhi Mang Xing", "志莽行书"],
    ["liu-jian-mao-cao", "Liu Jian Mao Cao", "刘建毛草"],
  ] },
  { name: ["无衬线", "Sans serif"], fonts: [
    ["inter", "Inter"], ["roboto", "Roboto"], ["open-sans", "Open Sans"],
    ["montserrat", "Montserrat"], ["nunito", "Nunito"], ["dm-sans", "DM Sans"],
    ["space-grotesk", "Space Grotesk"], ["manrope", "Manrope"], ["oswald", "Oswald"],
  ] },
  { name: ["衬线", "Serif"], fonts: [
    ["playfair-display", "Playfair Display"], ["lora", "Lora"], ["merriweather", "Merriweather"],
    ["source-serif-4", "Source Serif 4"], ["fraunces", "Fraunces"],
  ] },
  { name: ["等宽", "Monospace"], fonts: [
    ["jetbrains-mono", "JetBrains Mono"], ["fira-code", "Fira Code"],
    ["inconsolata", "Inconsolata"], ["roboto-mono", "Roboto Mono"],
  ] },
  { name: ["圆体与手写", "Rounded and script"], fonts: [
    ["comfortaa", "Comfortaa"], ["caveat", "Caveat"], ["dancing-script", "Dancing Script"],
  ] },
] as const

type FontEntry = typeof groups[number]["fonts"][number]
export type AppFont = "system" | FontEntry[0]
export const fontGroups: readonly { name: readonly [string, string]; fonts: readonly FontEntry[] }[] = groups
const fonts = fontGroups.flatMap(({ fonts }) => fonts)
const systemFamily = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif'

export function normalizeFont(value: unknown): AppFont {
  return fonts.find(([id]) => id === value)?.[0] ?? "system"
}

export function fontStack(value: AppFont) {
  const entry = fonts.find(([id]) => id === value)
  if (!entry) return systemFamily
  const [id, name, chinese] = entry
  // The seven single-weight calligraphic/display faces include Latin and
  // digits. Pair the Latin-only families with Chinese of a similar style.
  if (chinese) return `"${name}${id.startsWith("noto-") ? " Variable" : ""}", ${systemFamily}`
  const chineseFamily = groups[2].fonts.some(([type]) => type === id) ? "Noto Serif SC Variable"
    : id === "caveat" || id === "dancing-script" ? "Ma Shan Zheng" : "Noto Sans SC Variable"
  return `"${name} Variable", "${chineseFamily}", ${systemFamily}`
}

export function useAppFont(value: AppFont) {
  useLayoutEffect(() => {
    if (value === "system") return
    const root = document.documentElement
    const family = fontStack(value)
    root.style.setProperty("--font-sans", family)
    root.style.setProperty("--font-mono", family)
    root.toggleAttribute("data-fixed-code-font", !groups[3].fonts.some(([id]) => id === value))
    return () => {
      root.style.removeProperty("--font-sans")
      root.style.removeProperty("--font-mono")
      root.removeAttribute("data-fixed-code-font")
    }
  }, [value])
}
