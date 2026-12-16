// Scope the clock to the imported React Bits wallpaper modules. Keep unmodified
// registry files on the same clock after upgrades. Never patch window, controls,
// chart animation, interactions or the Liquid Glass renderer.
export function pacedScenes() {
  return {
    name: "lgclash-wallpaper-clock",
    enforce: "pre" as const,
    transform(code: string, id: string) {
      if (!/\/src\/components\/backgrounds\/[^/]+\.jsx$/.test(id) || !code.includes("requestAnimationFrame(")) return;
      // An import is module-scoped even when appended. Preserve upstream line
      // numbers, "use client" directives and the original module's source map.
      const clock = 'import { requestSceneFrame as requestAnimationFrame, cancelSceneFrame as cancelAnimationFrame } from "../../theme/sceneFrames";';
      return { code: code + "\n" + clock, map: null };
    },
  };
}
