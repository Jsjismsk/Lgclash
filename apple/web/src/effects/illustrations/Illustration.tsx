import Strands from "../../../../../src/components/Strands"
import DitherVeil from "./DitherVeil"
import HalftoneReveal from "./HalftoneReveal"
import ditherExample from "./assets/dither-example.jpg?inline"
import halftoneExample from "./assets/halftone-example.jpg?inline"
import { blendColor, defaultColors, paletteRoles, readableColor } from "../palette/theme"
import type { DashboardArt } from "./artwork"

export function Illustration({ art, image, connected = false, preview = false, surface, colors = defaultColors }: {
  art: DashboardArt
  image?: string
  connected?: boolean
  preview?: boolean
  surface?: "light" | "dark"
  colors?: string[]
}) {
  const [primary, , warm, light, cool, , deep] = paletteRoles(colors)
  const lightSurface = surface === "light"
  const violetInk = readableColor(blendColor(primary, deep, 0.46), lightSurface ? false : true)
  if (art === "strands") {
    return (
      <Strands
        className="hero-strands"
        colors={colors}
        lightMode={surface === "light"}
        glassSize={1.02}
        energy={connected ? 0.92 : 0.64}
        speed={connected ? 1.13 : 0.82}
        maxDevicePixelRatio={2}
        fallback={<div className="hero-art-static" />}
      />
    )
  }
  if (art === "dither") {
    return (
      <DitherVeil
        src={image || ditherExample}
        fit="contain"
        inkColor={lightSurface ? violetInk : surface === "dark" ? "#000000" : blendColor(deep, "#101018", 0.68)}
        paperColor={lightSurface ? "#ffffff" : blendColor(light, "#ffffff", 0.45)}
        pixelSize={preview ? 2 : 3}
        revealRadius={preview ? 72 : 120}
        rim={0.075}
        rimColor={blendColor(primary, cool, 0.33)}
        wander
      />
    )
  }
  return (
    <HalftoneReveal
      src={image || halftoneExample}
      fit="contain"
      mode="duotone"
      inkColor={lightSurface ? violetInk : blendColor(light, "#ffffff", 0.45)}
      accentColor={lightSurface ? readableColor(warm, false) : blendColor(warm, light, 0.25)}
      paperColor={surface === "light" ? "#ffffff" : surface === "dark" ? "#000000" : "#181120"}
      cellSize={preview ? 4 : 5}
      revealRadius={preview ? 68 : 118}
      wander
    />
  )
}
