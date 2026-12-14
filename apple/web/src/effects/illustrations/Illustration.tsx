import Strands from "../../../../../src/components/Strands"

export function Illustration({ connected = false, dark, colors }: {
  connected?: boolean
  dark: boolean
  colors: string[]
}) {
  return (
    <Strands
      className="hero-strands"
      captureInGlass
      colors={colors}
      lightMode={!dark}
      glassSize={1.02}
      energy={connected ? 0.92 : 0.64}
      speed={connected ? 1.13 : 0.82}
      maxDevicePixelRatio={2}
      fallback={<div className="hero-art-static" />}
    />
  )
}
