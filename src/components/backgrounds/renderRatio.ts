// Keep the original cost unless the scene explicitly requests a preview
// or a full-resolution surface. Bound large WebViews by area and texture size.
export function renderRatio(
  width: number,
  height: number,
  dpr: number | undefined,
  fallback: number,
  pixelBudget = 4_500_000,
) {
  const device = window.devicePixelRatio || 1;
  if (dpr === undefined) return Math.min(device, fallback);
  return Math.min(
    dpr > 0 ? dpr : fallback,
    device,
    Math.sqrt(pixelBudget / Math.max(1, width * height)),
    4096 / Math.max(1, width, height),
  );
}
