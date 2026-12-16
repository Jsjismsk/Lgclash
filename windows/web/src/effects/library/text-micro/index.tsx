import { cloneElement, isValidElement, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"
import type { ReactNode } from "react"
import DecryptedText from "./upstream/DecryptedText"
import DepthText from "./upstream/DepthText"
import EchoText from "./upstream/EchoText"
import FoldText from "./upstream/FoldText"
import GlitchText from "./upstream/GlitchText"
import GradientText from "./upstream/GradientText"
import ShinyText from "./upstream/ShinyText"
import SloshGauge from "./upstream/SloshGauge"
import StatusMark from "./upstream/StatusMark"
import StrokeText from "./upstream/StrokeText"
import WarmTooltip from "./upstream/WarmTooltip"
import type { WarmTooltipSide } from "./upstream/WarmTooltip"
import "./text-micro.css"

export const textVariants = [
  { id: "none", label: "无动效", english: "None" },
  { id: "shiny-text", label: "光泽文字", english: "Shiny Text" },
  { id: "gradient-text", label: "流动渐变", english: "Gradient Text" },
  { id: "echo-text", label: "文字回响", english: "Echo Text" },
  { id: "depth-text", label: "立体文字", english: "Depth Text" },
  { id: "glitch-text", label: "故障文字", english: "Glitch Text" },
  { id: "fold-text", label: "文字折叠", english: "Fold Text" },
  { id: "decrypted-text", label: "文字解密", english: "Decrypted Text" },
  { id: "stroke-text", label: "笔画描边", english: "Stroke Text" },
] as const

export const microVariants = [
  { id: "none", label: "无动效", english: "None" },
  { id: "status-mark", label: "状态轨迹", english: "Status Mark" },
  { id: "slosh-gauge", label: "液面仪表", english: "Slosh Gauge" },
  { id: "warm-tooltip", label: "渐显提示", english: "Warm Tooltip" },
] as const

export type TextEffectId = (typeof textVariants)[number]["id"]
export type MicroEffectId = (typeof microVariants)[number]["id"]
export type MicroStatus = "pending" | "running" | "done" | "failed"

export function normalizeTextEffect(value: unknown): TextEffectId {
  return textVariants.find(({ id }) => id === value)?.id ?? "none"
}

export function normalizeMicroEffect(value: unknown): MicroEffectId {
  return microVariants.find(({ id }) => id === value)?.id ?? "none"
}

const motionPreference = "(prefers-reduced-motion: reduce)"

function subscribeToReducedMotion(update: () => void) {
  const query = matchMedia(motionPreference)
  query.addEventListener("change", update)
  return () => query.removeEventListener("change", update)
}

function getReducedMotion() {
  return matchMedia(motionPreference).matches
}

type TextStyle = { size: number; weight: string; family: string; color: string }

function AnimatedInk({ text, effect, colors }: {
  text: string
  effect: "shiny-text" | "stroke-text"
  colors: readonly string[]
}) {
  const reference = useRef<HTMLSpanElement>(null)
  const [style, setStyle] = useState<TextStyle>()
  const primary = colors[0] ?? "#9c72d2"

  useLayoutEffect(() => {
    const element = reference.current
    if (!element) return
    const update = () => {
      const textStyle = getComputedStyle(element)
      const next = {
        size: Number.parseFloat(textStyle.fontSize),
        weight: textStyle.fontWeight,
        family: textStyle.fontFamily,
        color: textStyle.color,
      }
      setStyle((previous) =>
        previous?.size === next.size && previous.weight === next.weight &&
        previous.family === next.family && previous.color === next.color ? previous : next,
      )
    }
    update()
    const dimensions = new ResizeObserver(update)
    dimensions.observe(element)
    const theme = new MutationObserver(update)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] })
    return () => {
      dimensions.disconnect()
      theme.disconnect()
    }
  }, [])

  if (effect === "shiny-text") {
    return <span ref={reference}>
      {style ? <ShinyText text={text} color={style.color} shineColor={primary} shineWidth={44} speed={2.3} delay={0.8} /> : text}
    </span>
  }

  return <span className="text-effect-stroke">
    <span ref={reference} className={style ? "text-effect-stroke-sizer" : undefined}>{text}</span>
    {style && <span className="text-effect-stroke-drawing">
      <StrokeText text={text} fontSize={style.size} fontWeight={style.weight} fontFamily={style.family}
        letterSpacing={0} strokeColor={primary} fillColor={style.color} strokeWidth={1.5}
        drawDuration={0.7} stagger={0.035} fillDelay={0.05} trigger="mount" fillMode="fade" />
    </span>}
  </span>
}

const defaultColors: readonly string[] = []

export function AnimatedTitle({ text, effect, colors = defaultColors }: {
  text: string
  effect: TextEffectId
  colors?: readonly string[]
}) {
  const reduced = useSyncExternalStore(subscribeToReducedMotion, getReducedMotion, () => true)
  if (effect === "none" || reduced) return text

  const primary = colors[0] ?? "#9c72d2"
  const secondary = colors.at(-1) ?? "#5950a4"
  const titleColors = [primary, secondary].map((color) => "color-mix(in srgb, currentColor 62%, " + color + ")")
  const effects: Record<Exclude<TextEffectId, "none">, ReactNode> = {
    "shiny-text": <AnimatedInk text={text} effect="shiny-text" colors={colors} />,
    "gradient-text": <GradientText variant="flow" colors={titleColors} animationSpeed={7} scale={0.8}>{text}</GradientText>,
    "echo-text": <EchoText key={text} text={text} echoes={4} offset={18} fade={0.6} lag={0.14} duration={0.72}
      mode="entrance" direction="up" echoColors={[primary, secondary]} fontSize="inherit" fontWeight="inherit" color="currentColor" />,
    "depth-text": <DepthText text={text} layers={6} depth={3.6} tilt={4} pointerTracking autoOrbit orbitSpeed={0.24}
      faceColor="currentColor" depthColor={primary} fontSize="inherit" fontWeight="inherit" />,
    "glitch-text": <GlitchText mode="rgb" trigger="hover" intensity={0.45} offset={2} enableShadows shadowColors={[primary, secondary]}
      fontSize="inherit" fontWeight="inherit" color="currentColor">{text}</GlitchText>,
    "fold-text": <FoldText key={text} text={text} splitBy="char" foldStyle="paper" trigger="mount" duration={0.65}
      stagger={0.033} creaseShading={0.33} fontSize="inherit" fontWeight="inherit" color="currentColor" />,
    "decrypted-text": <DecryptedText key={text} text={text} animateOn="view" sequential speed={28}
      revealDirection="center" useOriginalCharsOnly scrambleColor={primary} />,
    "stroke-text": <AnimatedInk text={text} effect="stroke-text" colors={colors} />,
  }

  return (
    <span className="text-effect" data-text-effect={effect}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="text-effect-visual">{effects[effect]}</span>
    </span>
  )
}

const levels: Record<MicroStatus, number> = { pending: 0, running: 45, done: 100, failed: 0 }
const keyboardTriggers = new Set(["button", "input", "select", "summary", "textarea"])

export function MicroEffect({ effect, children, className, status = "pending", label, strength, color, tooltipSide = "bottom" }: {
  effect: MicroEffectId
  children: ReactNode
  className?: string
  status?: MicroStatus
  label?: string
  strength?: number
  color?: string
  tooltipSide?: WarmTooltipSide
}) {
  if (effect === "none") return children

  if (effect === "warm-tooltip" && label) {
    let trigger = isValidElement<Record<string, unknown>>(children) ? children : <span tabIndex={0}>{children}</span>
    if (typeof trigger.type === "string" && !keyboardTriggers.has(trigger.type) &&
      !(trigger.type === "a" && trigger.props.href) && trigger.props.tabIndex === undefined) {
      // The connection badge is a status, so opt it into keyboard tooltip access.
      trigger = cloneElement(trigger, { tabIndex: 0 })
    }
    return <span className={className} data-micro-effect={effect}>
      <WarmTooltip content={label} showFuse side={tooltipSide} gap={8} surfaceColor="var(--glass-popover)" inkColor="var(--foreground)">
        {trigger}
      </WarmTooltip>
    </span>
  }

  const level = strength !== undefined && Number.isFinite(strength) ? Math.min(100, Math.max(0, strength)) : levels[status]
  const accent = color ?? "var(--primary)"
  const destructive = color ?? "var(--destructive)"
  const decorative = effect === "status-mark"
    ? <StatusMark status={status} size={15} color={accent} doneColor={accent} errorColor={destructive} />
    : effect === "slosh-gauge"
      ? <SloshGauge value={level} showValue={false} width={12} height={18} radius={5}
          liquidColor={status === "failed" ? destructive : accent} glassColor="var(--glass-control)" ticks={0} splash={0.55} />
      : null

  return (
    <span className={className} data-micro-effect={effect}>
      {decorative && <span aria-hidden="true" className="micro-effect-mark">{decorative}</span>}
      {children}
    </span>
  )
}
