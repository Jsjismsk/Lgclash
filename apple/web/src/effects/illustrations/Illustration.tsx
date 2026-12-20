import { StillOrb } from "../../../../../src/experience/StillOrb"
import { orbMotion } from "../../../../../src/routing/OrbControl"
import Strands from "../../../../../src/components/Strands"
import { useVisualEffects } from "../library/preferences"

export function Illustration({ connected = false, dark, colors, busy = false, down = 0, up = 0 }: {
  connected?: boolean
  busy?: boolean
  down?: number
  up?: number
  dark: boolean
  colors: string[]
}) {
  const { graphics } = useVisualEffects()
  if (graphics === "static") return <StillOrb colors={colors} dark={dark}/>
  return (
    <Strands
      className="hero-strands"
      captureInGlass
      colors={colors}
      lightMode={!dark}
      glassSize={1.02}
      {...orbMotion(connected, busy, down, up)}
      maxDevicePixelRatio={graphics === "balanced" ? 1.5 : 2}
      fallback={<StillOrb colors={colors} dark={dark}/>}
    />
  )
}
