import createRenderer, { type VirtualContext } from "virtual-webgl";

// Sharing a single drawing context lets a screenful of React Bits shaders
// coexist with the full-screen wallpaper, Strands and the glass controls.
export class PreviewRenderer {
  private gl?: WebGL2RenderingContext;
  private create?: ReturnType<typeof createRenderer>;
  private contexts = new Map<HTMLCanvasElement, VirtualContext>();

  private lost = () => {
    this.gl = undefined;
    this.create = undefined;
    // The backing canvas is detached. Notify the scene boundaries on screen
    // so they can display their local fallback until the next mount.
    for (const canvas of this.contexts.keys()) {
      canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    }
    this.contexts.clear();
  };

  private context(canvas: HTMLCanvasElement, options?: WebGLContextAttributes) {
    const cached = this.contexts.get(canvas);
    if (cached) return cached;
    if (!this.create) {
      const gl = document.createElement("canvas").getContext("webgl2", {
        antialias: false, depth: false, preserveDrawingBuffer: true,
      });
      if (!gl) {
        canvas.dispatchEvent(new Event("webglcontextcreationerror"));
        return null;
      }
      gl.canvas.addEventListener("webglcontextlost", this.lost, { once: true });
      this.gl = gl;
      this.create = createRenderer(gl);
    }
    const context = this.create(canvas, "webgl2", { depth: false, ...options });
    this.contexts.set(canvas, context);
    return context;
  }

  whenReady(host: HTMLElement, freeze?: (host: HTMLElement) => void) {
    const canvas = host.querySelector("canvas");
    const context = canvas && this.contexts.get(canvas);
    const show = () => {
      if (!host.isConnected) return;
      if (freeze) freeze(host);
      else host.dataset.ready = "";
    };
    if (context) {
      const draw = context.composite;
      context.composite = function (gl) {
        draw.call(this, gl);
        this.composite = draw;
        show();
      };
      return () => { context.composite = draw; };
    }
    // Canvas 2D, DOM and the independent Three/OGL scenes draw on their own RAF.
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(show); });
    return () => cancelAnimationFrame(frame);
  }

  // React Bits obtains its context in a passive effect. Route only this
  // thumbnail's canvas to the shared renderer before that effect runs.
  attach(canvas: HTMLCanvasElement) {
    const native = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(canvas, "getContext", {
      configurable: true,
      value: (kind: string, options?: WebGLContextAttributes) =>
        kind === "webgl2" ? this.context(canvas, options) : native.call(canvas, kind, options),
    });
    return () => {
      if (canvas.isConnected) return;
      this.contexts.get(canvas)?.dispose();
      this.contexts.delete(canvas);
      Reflect.deleteProperty(canvas, "getContext");
    };
  }

  destroy() {
    if ([...this.contexts.keys()].some(canvas => canvas.isConnected)) return;
    this.gl?.canvas.removeEventListener("webglcontextlost", this.lost);
    this.gl?.getExtension("WEBGL_lose_context")?.loseContext();
    this.create = undefined;
    this.gl = undefined;
    this.contexts.clear();
  }
}
