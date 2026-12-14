import Strands from "../../../../../src/components/Strands"
import DitherVeil from "./DitherVeil"
import HalftoneReveal from "./HalftoneReveal"
import ditherExample from "./assets/dither-example.jpg?inline"
import halftoneExample from "./assets/halftone-example.jpg?inline"
import type { DashboardArt } from "./artwork"

const colors = ["#e487a2", "#db657e", "#fdad83", "#ffdbc7", "#bdb8ff", "#7451ee", "#35449e"]

export function Illustration({ art, image, connected = false, preview = false, surface }: {
  art: DashboardArt
  image?: string
  connected?: boolean
  preview?: boolean
  surface?: "light" | "dark"
}) {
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
        fit="cover"
        inkColor={surface === "light" ? "#39264d" : surface === "dark" ? "#000000" : "#130f1c"}
        paperColor={surface === "light" ? "#ffffff" : "#e0ceff"}
        pixelSize={preview ? 2 : 3}
        revealRadius={preview ? 72 : 120}
        rim={0.075}
        rimColor="#d7a4fd"
        wander
      />
    )
  }
  return (
    <HalftoneReveal
      src={image || halftoneExample}
      mode="duotone"
      inkColor={surface === "light" ? "#382a52" : "#f1dcff"}
      accentColor={surface === "light" ? "#a65077" : "#f99379"}
      paperColor={surface === "light" ? "#ffffff" : surface === "dark" ? "#000000" : "#181120"}
      cellSize={preview ? 4 : 5}
      revealRadius={preview ? 68 : 118}
      wander
    />
  )
}
