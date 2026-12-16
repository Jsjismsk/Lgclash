import { useEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { useReducedMotion } from "@/effects/backgrounds/scene"
import BlurText from "./upstream/BlurText"
import BranchedMenu from "./upstream/BranchedMenu"
import CountUp from "./upstream/CountUp"
import MaskedHeading from "./upstream/MaskedHeading"
import SplitFlapText from "./upstream/SplitFlapText"
import SplitText from "@/components/SplitText"
import { windowsHandler } from "@/windows"
import SpringCheck from "./upstream/SpringCheck"
import "./shell-effects.css"

interface NearbyLink {
  element: HTMLAnchorElement
  target: number
  value: number
}

// The Line Sidebar's smooth falloff and frame-independent easing, applied to
// the app's existing anchor elements instead of clickable list items.
export function useSidebarProximity() {
  const nav = useRef<HTMLElement>(null)
  const reduced = useReducedMotion()

  useEffect(() => {
    const root = nav.current
    if (!root || reduced) return

    const links: NearbyLink[] = Array.from(root.querySelectorAll<HTMLAnchorElement>("a")).map(
      (element) => ({ element, target: 0, value: 0 })
    )
    let frame = 0
    let last = 0

    function paint(now: number) {
      const elapsed = Math.min(now - last, 50)
      last = now
      const amount = 1 - Math.exp(-elapsed / 95)
      let moving = false

      for (const link of links) {
        const next = link.value + (link.target - link.value) * amount
        const settled = Math.abs(link.target - next) < 0.002
        link.value = settled ? link.target : next
        link.element.style.setProperty("--shell-nav-nearness", link.value.toFixed(3))
        moving ||= !settled
      }

      frame = moving ? requestAnimationFrame(paint) : 0
    }

    function start() {
      if (frame) return
      last = performance.now()
      frame = requestAnimationFrame(paint)
    }

    function handleMove(event: PointerEvent) {
      if (event.pointerType === "touch") return
      for (const link of links) {
        const rect = link.element.getBoundingClientRect()
        const distance = Math.abs(event.clientY - (rect.top + rect.height / 2))
        const proximity = Math.max(0, 1 - distance / 58)
        link.target = proximity * proximity * (3 - 2 * proximity)
      }
      start()
    }

    function handleLeave() {
      for (const link of links) link.target = 0
      start()
    }

    root.addEventListener("pointermove", handleMove)
    root.addEventListener("pointerleave", handleLeave)
    return () => {
      root.removeEventListener("pointermove", handleMove)
      root.removeEventListener("pointerleave", handleLeave)
      cancelAnimationFrame(frame)
      for (const link of links) link.element.style.removeProperty("--shell-nav-nearness")
    }
  }, [reduced])

  return nav
}

export function ProfileCount({ count }: { count: number }) {
  const reduced = useReducedMotion()
  if (count < 1) return null

  return <span className="shell-profile-count" aria-hidden="true">
    {reduced ? count : <CountUp key={count} to={count} duration={0.42} trigger="load" mode="roll" replayOnHover={false} />}
  </span>
}

export function BreadcrumbLabel({ title }: { title: string }) {
  const reduced = useReducedMotion()
  return reduced
    ? <span className="shell-breadcrumb">{title}</span>
    : <div className="shell-breadcrumb">
        <BlurText key={title} text={title} className="shell-breadcrumb-text" trigger="load" effect="focus"
          distance={3} blur={4} delay={20} stepDuration={0.16} />
      </div>
}

export function RouteHeading({ title }: { title: string }) {
  const reduced = useReducedMotion()
  if (windowsHandler() && !reduced) return (
    <h1 id="app-route-heading" tabIndex={-1} aria-label={title}>
      <SplitText key={title} tag="span" text={title} textAlign="left" trigger="load"
        effect="blur" hoverEffect="lift" duration={0.48} delay={36} />
    </h1>
  )
  return reduced
    ? <h1 id="app-route-heading" tabIndex={-1}>{title}</h1>
    : <MaskedHeading key={title} id="app-route-heading" className="shell-route-heading" text={title}
        tag="h1" tabIndex={-1} aria-label={title} reveal="wipe" trigger="mount" duration={0.52}
        stagger={0.022} fillScale={1} drift={0} parallax={0} hoverZoom={0} outline={false} spotlight={false}
        align="left" textScale={null} weight={740} lineHeight={1.18} tracking={-0.055} />
}

export function ConnectionFlap({ text }: { text: string }) {
  const reduced = useReducedMotion()
  if (reduced) return text
  return (
    <SplitFlapText as="span" className="shell-status-flap" text={text} tileStyle="minimal"
      tileColor="transparent" textColor="currentColor" flipDuration={0.12} stagger={0.016}
      fontSize={11} padTo={0} gap={0} loop={false} intro={false} flipsPerChar={0} />
  )
}

/** A drawn completion mark, never exposed as a disabled checkbox. */
export function ConnectionCheck() {
  const [ready, setReady] = useState(false)
  const reduced = useReducedMotion()
  useEffect(() => {
    if (reduced) return
    const frame = requestAnimationFrame(() => setReady(true))
    return () => cancelAnimationFrame(frame)
  }, [reduced])

  return <SpringCheck decorative label={null} checked={reduced || ready} boxSize={14} boxRadius={5}
    color="var(--success)" fillColor="transparent" checkColor="var(--success)" strike="none"
    className="shell-connection-check" />
}

export interface CompactTool {
  value: string
  label: string
  icon: ReactNode
  href: string
}

export function CompactTools({ label, tools, active, onSelect }: {
  label: string
  tools: CompactTool[]
  active: string
  onSelect: (value: string) => void
}) {
  const reduced = useReducedMotion()
  return <BranchedMenu className="shell-compact-tools"
    items={[{ label, children: tools }]} defaultOpen={0} defaultActive={active} onSelect={onSelect}
    ariaLabel={label} color="var(--foreground)" accentColor="var(--primary)" lineColor="var(--glass-hairline)"
    width={218} rowHeight={35} indent={34} trunk={12} fontSize={13}
    drawDuration={reduced ? 0 : 310} foldDuration={reduced ? 0 : 230} />
}
