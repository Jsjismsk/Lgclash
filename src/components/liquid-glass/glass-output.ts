// Canvases owned by the engine since it reset their backing stores. Their only
// pixel source is its WebGL framebuffer, which enforces texture origin checks.
export const glassOutputs = new WeakSet<HTMLCanvasElement>()
