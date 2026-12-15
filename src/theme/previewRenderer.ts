import createRenderer, { type VirtualContext } from "virtual-webgl";

type StartPreview = (release: () => void) => void;
const concurrentPreviews = 2;

// One scheduler and drawing context live for exactly one visit to the gallery.
export class PreviewRenderer {
  private gl?: WebGL2RenderingContext;
  private create?: ReturnType<typeof createRenderer>;
  private contexts = new Map<HTMLCanvasElement, VirtualContext>();
  private observer?: IntersectionObserver;
  private jobs = new Map<Element, StartPreview>();
  private visibility = new Map<Element, (visible: boolean) => void>();
  private visible = new Set<Element>();
  private frame = 0;
  private running = 0;

  private nextPreview() {
    for (const job of this.jobs) {
      const [tile] = job;
      if (tile.isConnected && (!this.visibility.has(tile) || this.visible.has(tile))) return job;
    }
  }

  // A slot stays occupied through lazy module loading and the first composite.
  // Starting only one scene per frame alone does not bound that work.
  private scheduleFrame() {
    if (!this.frame && this.running < concurrentPreviews && this.nextPreview()) {
      this.frame = requestAnimationFrame(this.startNext);
    }
  }

  private startNext = () => {
    this.frame = 0;
    const next = this.nextPreview();
    if (!next || this.running >= concurrentPreviews) return;
    const [tile, start] = next;
    this.jobs.delete(tile);
    this.running += 1;
    let released = false;
    start(() => {
      if (released) return;
      released = true;
      this.running -= 1;
      this.scheduleFrame();
    });
    this.scheduleFrame();
  };

  watch(tile: HTMLElement, onVisibility: (visible: boolean) => void) {
    this.observer ??= new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        const notify = this.visibility.get(target);
        if (!notify) continue;
        if (isIntersecting) this.visible.add(target);
        else this.visible.delete(target);
        notify(isIntersecting);
      }
      this.scheduleFrame();
    }, { root: tile.closest(".pane") });
    this.visibility.set(tile, onVisibility);
    this.observer.observe(tile);
    return () => {
      this.observer?.unobserve(tile);
      this.visibility.delete(tile);
      this.visible.delete(tile);
      this.jobs.delete(tile);
    };
  }

  schedule(tile: HTMLElement, start: StartPreview) {
    this.jobs.set(tile, start);
    this.scheduleFrame();
    return () => {
      if (this.jobs.get(tile) === start) this.jobs.delete(tile);
    };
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
    this.visibility.clear();
    this.visible.clear();
    this.jobs.clear();
    this.gl?.canvas.removeEventListener("webglcontextlost", this.lost);
    this.gl?.getExtension("WEBGL_lose_context")?.loseContext();
    this.create = undefined;
    this.gl = undefined;
    this.contexts.clear();
  }
}
