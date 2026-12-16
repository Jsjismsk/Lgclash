import type { CSSProperties, ReactNode } from "react"
import { useReducedMotion } from "@/effects/backgrounds/scene"
import { useVisualEffects } from "../preferences"
import { isHex } from "@/effects/palette/theme"
import { cn } from "@/lib/utils"
import AnimatedContent from "./upstream/AnimatedContent"
import BorderGlow from "./upstream/BorderGlow"
import ClickSpark from "./upstream/ClickSpark"
import ElectricBorder from "./upstream/ElectricBorder"
import FadeContent from "./upstream/FadeContent"
import GlareHover from "./upstream/GlareHover"
import GradualBlur from "./upstream/GradualBlur"
import Magnet from "./upstream/Magnet"
import Noise from "./upstream/Noise"
import SpotlightCard from "./upstream/SpotlightCard"
import StarBorder from "./upstream/StarBorder"
import "./dashboard-effects.css"

export const dashboardEffectOptions = [
  { value: "none", label: "默认", englishLabel: "Default" },
  { value: "border-glow", label: "边缘光晕", englishLabel: "Border Glow" },
  { value: "electric-border", label: "电光描边", englishLabel: "Electric Border" },
  { value: "star-border", label: "星轨描边", englishLabel: "Star Border" },
  { value: "glare-hover", label: "掠光", englishLabel: "Glare Hover" },
  { value: "spotlight-card", label: "聚光玻璃", englishLabel: "Spotlight Card" },
  { value: "click-spark", label: "点击星火", englishLabel: "Click Spark" },
  { value: "magnet", label: "磁吸浮动", englishLabel: "Magnet" },
  { value: "gradual-blur", label: "边缘柔焦", englishLabel: "Gradual Blur" },
  { value: "noise", label: "胶片颗粒", englishLabel: "Noise" },
  { value: "fade-content", label: "对焦淡入", englishLabel: "Fade Content" },
  { value: "animated-content", label: "浮升入场", englishLabel: "Animated Content" },
] as const

export type DashboardEffectId = (typeof dashboardEffectOptions)[number]["value"]

export function normalizeDashboardEffect(value: unknown): DashboardEffectId {
  return dashboardEffectOptions.find((option) => option.value === value)?.value ?? "none"
}

interface DashboardEffectProps {
  effect: DashboardEffectId
  color: string
  dark?: boolean
  children: ReactNode
  className?: string
}

const transparentSpotlight = {
  "--spotlight-card-surface": "transparent",
  "--spotlight-card-shadow": "none",
  "--spotlight-card-border": "transparent",
} as CSSProperties

// Border Glow takes an HSL tuple for its light and hex for its mesh gradient.
function glowHsl(hex: string): string {
  const [red, green, blue] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
  const highest = Math.max(red, green, blue)
  const lowest = Math.min(red, green, blue)
  const chroma = highest - lowest
  const lightness = (highest + lowest) / 2
  if (!chroma) return `0 0 ${lightness * 100}`

  const sector = highest === red ? (green - blue) / chroma : highest === green ? 2 + (blue - red) / chroma : 4 + (red - green) / chroma
  const hue = (sector * 60 + 360) % 360
  const saturation = chroma / (1 - Math.abs(2 * lightness - 1))
  return `${hue.toFixed(1)} ${(saturation * 100).toFixed(1)} ${(lightness * 100).toFixed(1)}`
}

function EffectSurface({ effect, color, dark, children }: Omit<DashboardEffectProps, "className">) {
  const theme = dark ? "dark" : "light"
  switch (effect) {
    case "border-glow":
      return (
        <BorderGlow className="dashboard-effect-surface" colors={[color]} glowColor={glowHsl(color)}
          backgroundColor="transparent" fillOpacity={0.18} borderRadius={22} glowRadius={24}
          edgeSensitivity={24} glowIntensity={0.55} animated>
          {children}
        </BorderGlow>
      )
    case "electric-border":
      return (
        <ElectricBorder className="dashboard-effect-surface" color={color} theme={theme}
          borderRadius={22} thickness={1.15} chaos={0.24} intensity={0.66}
          spread={0.75} speed={0.63} arcs={0.25}>
          {children}
        </ElectricBorder>
      )
    case "star-border":
      return (
        <StarBorder as="div" className="dashboard-effect-surface" color={color} theme={theme}
          radius={22} backgroundColor="transparent" textColor="inherit" borderColor="transparent"
          duration={7.5} glow={0.62} trailLength={0.14} sparkle>
          {children}
        </StarBorder>
      )
    case "glare-hover":
      return (
        <GlareHover className="dashboard-effect-surface" width="100%" height="100%"
          borderRadius="22px" background="transparent" borderColor="transparent" glareColor={color}
          mode="follow" transitionDuration={450} glareOpacity={0.28} glareSize={44} rimGlint>
          {children}
        </GlareHover>
      )
    case "spotlight-card":
      return (
        <SpotlightCard className="dashboard-effect-surface" style={transparentSpotlight} theme={theme}
          spotlightColor={color} intensity={0.84} softness={0.7} spotlightSize={210}
          borderGlow={0.72}>
          {children}
        </SpotlightCard>
      )
    case "click-spark":
      return (
        <ClickSpark className="dashboard-effect-surface" sparkColor={color} shape="streak"
          sparkRadius={23} sparkSize={10} sparkWidth={1.5} sparkCount={7} duration={440} glow={0.52}>
          {children}
        </ClickSpark>
      )
    case "magnet":
      return (
        <Magnet wrapperClassName="dashboard-effect-surface" innerClassName="dashboard-effect-magnet"
          style={{ display: "grid" }} padding={38} magnetStrength={8} maxOffset={5} tilt={0} scale={1}>
          {children}
        </Magnet>
      )
    case "gradual-blur":
      return (
        <div className="dashboard-effect-surface">
          {children}
          <GradualBlur position="bottom" height={18} strength={1.55} layers={5}
            saturation={1.3} opacity={0.74} tint={`${color}32`} />
        </div>
      )
    case "noise":
      return (
        <div className="dashboard-effect-surface">
          {children}
          <Noise opacity={0.16} size={0.9} fps={16} blendMode="soft-light" dust={0.07} />
        </div>
      )
    case "fade-content":
      return (
        <FadeContent className="dashboard-effect-surface" effect="focus" trigger="mount" blur={8}
          duration={0.68} initialOpacity={0.15}>
          {children}
        </FadeContent>
      )
    case "animated-content":
      return (
        <AnimatedContent className="dashboard-effect-surface" trigger="mount" distance={17} scale={0.97}
          animateOpacity initialOpacity={0} blur={5} duration={0.55} ease="power3.out">
          {children}
        </AnimatedContent>
      )
    case "none":
      return children
  }
}

export function DashboardEffect({ effect, color, dark, className, children }: DashboardEffectProps) {
  const reduced = useReducedMotion()
  const { graphics } = useVisualEffects()
  const selected = reduced || (graphics === "static" && effect === "electric-border") ? "none" : normalizeDashboardEffect(effect)
  if (selected === "none" && !className) return children

  return (
    <div className={cn("dashboard-effect", className)} data-dashboard-effect={selected}>
      <EffectSurface effect={selected} color={isHex(color) ? color : "#8056c5"} dark={dark}>{children}</EffectSurface>
    </div>
  )
}
