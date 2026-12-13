// Private canvases whose only pixel source is an app-owned WebGL framebuffer.
// Other image, video and canvas sources still need the origin-clean probe.
export const glassOutputs = new WeakSet<HTMLCanvasElement>()
