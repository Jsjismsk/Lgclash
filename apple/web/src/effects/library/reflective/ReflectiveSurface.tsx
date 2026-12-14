import { useSyncExternalStore, type CSSProperties, type ReactNode } from "react"
import { useReducedMotion } from "@/effects/backgrounds/scene"
import { useVisualEffects } from "@/effects/library/preferences"
import { blendColor } from "@/effects/palette/theme"
import ReflectiveCard from "./ReflectiveCard"
import reflection from "./reflection.mp4?inline"
import "./reflective-profile.css"

function subscribeToGlass(update: () => void) {
  const observer = new MutationObserver(update)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-glass-transparent"] })
  return () => observer.disconnect()
}

const fullyTransparent = () => document.documentElement.hasAttribute("data-glass-transparent")

const glassMaterial = {
  "--rc-base": "var(--glass-surface)",
  "--rc-shadow": "var(--glass-shadow)",
  "--rc-rim": "var(--glass-hairline)",
  "--rc-rim-highlight": "color-mix(in srgb, var(--glass-bright) calc(var(--glass-density) * 68%), transparent)",
  "--rc-ink": "var(--foreground)",
  "--rc-muted": "var(--muted-foreground)",
} as CSSProperties

export function ReflectiveSurface({ variant, children }: {
  variant: "profile" | "panel"
  children: ReactNode
}) {
  const { dark, colors } = useVisualEffects()
  const reduced = useReducedMotion()
  const transparent = useSyncExternalStore(subscribeToGlass, fullyTransparent, () => false)
  const tint = blendColor(colors[0], "#ffffff", 0.68)

  return (
    <ReflectiveCard
      videoSrc={reduced ? undefined : reflection}
      webcam={false}
      material={!transparent}
      theme={dark ? "dark" : "light"}
      tint={tint}
      metalness={1}
      roughness={0.3}
      blurStrength={6}
      shine={1}
      glare={reduced ? 0 : 0.5}
      width="100%"
      height="100%"
      radius={22}
      enableTilt={!reduced && !transparent}
      tiltStrength={4}
      intro={variant === "profile" && !reduced && !transparent}
      className={variant === "profile" ? "profile-reflective" : "panel-reflective"}
      style={glassMaterial}
    >
      {children}
    </ReflectiveCard>
  )
}
