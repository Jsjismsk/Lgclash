import Strands from "../../../../../src/components/Strands"
import { useVisualEffects } from "../library/preferences"
import { SceneSurface } from "../SceneSurface"

export function Illustration({ connected = false, dark, colors }: {
  connected?: boolean
  dark: boolean
  colors: string[]
}) {
  const { graphics } = useVisualEffects()
  if (graphics === "static") return <div className="hero-art-static" />
  return (
    <SceneSurface>
      <Strands
        className="hero-strands"
        captureInGlass
        colors={colors}
        lightMode={!dark}
        glassSize={1.02}
        energy={connected ? 0.92 : 0.64}
        speed={connected ? 1.13 : 0.82}
        maxDevicePixelRatio={graphics === "balanced" ? 1.25 : 2}
        fallback={<div className="hero-art-static" />}
      />
    </SceneSurface>
  )
}
