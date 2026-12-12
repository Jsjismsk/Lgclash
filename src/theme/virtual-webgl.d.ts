// The pnpm patch exposes an opt-in factory, without installing any global hooks.
declare module "virtual-webgl" {
  export type VirtualContext = WebGL2RenderingContext & {
    composite(gl: WebGL2RenderingContext): void;
    dispose(): void;
  };
  export default function createRenderer(gl: WebGL2RenderingContext): (
    canvas: HTMLCanvasElement, type: "webgl2", options?: WebGLContextAttributes,
  ) => VirtualContext;
}
