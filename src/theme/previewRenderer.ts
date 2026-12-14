import createRenderer, { type VirtualContext } from "virtual-webgl";

// One scheduler and drawing context live for exactly one visit to the gallery.
export class PreviewRenderer {
  private gl?: WebGL2RenderingContext;
  private create?: ReturnType<typeof createRenderer>;
  private contexts = new Map<HTMLCanvasElement, VirtualContext>();
  private observer?: IntersectionObserver;
  private jobs = new Map<Element, () => void>();
  private visible = new Set<Element>();
  private frame = 0;

  // Start one scene per frame. A fast fling can move several screens' worth
  // of tiles through the observer before their modules or shaders are ready.
  // Only work that hasn't started can be removed from the queue.
  private startNext = () => {
    this.frame = 0;
    const tile = this.visible.values().next().value;
    if (!tile) return;
    const start = this.jobs.get(tile);
    this.unwatch(tile);
    start?.();
    if (this.visible.size) this.frame = requestAnimationFrame(this.startNext);
  };

  private unwatch(tile: Element) {
    this.observer?.unobserve(tile);
    this.jobs.delete(tile);
    this.visible.delete(tile);
  }

  schedule(tile: HTMLElement, start: () => void) {
    this.observer ??= new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (!this.jobs.has(target)) continue;
        if (isIntersecting) {
          target.setAttribute("data-queued", "");
          this.visible.add(target);
        } else {
          target.removeAttribute("data-queued");
          this.visible.delete(target);
        }
      }
      if (!this.frame && this.visible.size) this.frame = requestAnimationFrame(this.startNext);
    }, { root: tile.closest(".pane"), rootMargin: "48px 0px" });
    this.jobs.set(tile, start);
    this.observer.observe(tile);
    return () => this.unwatch(tile);
  }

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
  attach(canvas: HTMLCanvasElement, { shared = true, captureFrame = false } = {}) {
    const native = HTMLCanvasElement.prototype.getContext;
    let independent: WebGLRenderingContext | WebGL2RenderingContext | null = null;
    Object.defineProperty(canvas, "getContext", {
      configurable: true,
      value: (kind: string, options?: WebGLContextAttributes) => {
        if (kind === "webgl2" && shared) return this.context(canvas, options);
        if (kind === "webgl2" || kind === "webgl" || kind === "experimental-webgl") {
          const attributes = captureFrame ? { ...options, preserveDrawingBuffer: true } : options;
          independent = native.call(canvas, kind, attributes) as typeof independent;
          return independent;
        }
        return native.call(canvas, kind, options);
      },
    });
    return () => {
      if (canvas.isConnected) return;
      this.contexts.get(canvas)?.dispose();
      this.contexts.delete(canvas);
      if (independent && !independent.isContextLost()) {
        independent.getExtension("WEBGL_lose_context")?.loseContext();
      }
      Reflect.deleteProperty(canvas, "getContext");
    };
  }

  destroy() {
    if ([...this.contexts.keys()].some(canvas => canvas.isConnected)) return;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.observer?.disconnect();
    this.observer = undefined;
    this.visible.clear();
    this.jobs.clear();
    this.gl?.canvas.removeEventListener("webglcontextlost", this.lost);
    this.gl?.getExtension("WEBGL_lose_context")?.loseContext();
    this.create = undefined;
    this.gl = undefined;
    this.contexts.clear();
  }
}
