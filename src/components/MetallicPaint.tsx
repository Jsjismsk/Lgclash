// React Bits MetallicPaint, adapted for one pass over the transparent app icon.
// See THIRD_PARTY_NOTICES.txt for the original component's license.
import { useEffect, useRef } from "react";
import appIcon from "@/assets/icon.webp";
import fragment from "./MetallicPaint.frag?raw";

const SIZE = 128;
const DURATION = 1600;
const vertex = `#version 300 es
out vec2 v_imageUV;
void main() {
  vec2 uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  v_imageUV = vec2(uv.x, 1.0 - uv.y);
  gl_Position = vec4(2.0 * uv - 1.0, 0.0, 1.0);
}`;

// The same red-black Poisson solve as MetallicPaint, done once at toolbar
// resolution. Store depth and original alpha in a single two-channel texture.
function shape(image: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0, SIZE, SIZE);
  const pixels = ctx.getImageData(0, 0, SIZE, SIZE).data;
  const field = new Float32Array(SIZE * SIZE);
  const data = new Uint8Array(2 * field.length);
  const passes: number[][] = [[], []];
  for (let i = 0; i < field.length; i++) data[2 * i + 1] = pixels[4 * i + 3];
  const inside = (i: number) => data[2 * i + 1] > 0;
  for (let y = 1; y < SIZE - 1; y++) {
    for (let x = 1; x < SIZE - 1; x++) {
      const i = y * SIZE + x;
      if (inside(i) && inside(i - 1) && inside(i + 1) && inside(i - SIZE) && inside(i + SIZE)
        && inside(i - SIZE - 1) && inside(i - SIZE + 1) && inside(i + SIZE - 1) && inside(i + SIZE + 1)) {
        passes[(x + y) % 2].push(i);
      }
    }
  }
  for (let n = 0; n < 40; n++) {
    for (const pass of passes) {
      for (const i of pass) {
        const sum = field[i + 1] + field[i - 1] + field[i - SIZE] + field[i + SIZE];
        field[i] = 1.9 * (0.01 + sum) / 4 - 0.9 * field[i];
      }
    }
  }
  let peak = 0;
  for (const depth of field) peak = Math.max(peak, depth);
  for (let i = 0; i < field.length; i++) data[2 * i] = Math.round(255 * (1 - field[i] / (peak || 1)));
  return data;
}

// Only one home page can be mounted. Reuse the compiled material and mask
// between visits without keeping a drawing loop alive when the icon is still.
let shared: ReturnType<typeof createSurface> | undefined;

function createSurface(image: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  canvas.className = "pointer-events-none absolute inset-0 size-full";
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl2", { alpha: true, depth: false, antialias: false });
  if (!gl) return null;
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  const program = gl.createProgram();
  if (!program) return null;
  for (const code of [vertex, fragment]) {
    const shader = gl.createShader(code === vertex ? gl.VERTEX_SHADER : gl.FRAGMENT_SHADER);
    if (!shader) return null;
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  const texture = gl.createTexture();
  if (!texture) return null;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, SIZE, SIZE, 0, gl.RG, gl.UNSIGNED_BYTE, shape(image));

  canvas.addEventListener("webglcontextlost", () => {
    if (shared?.canvas === canvas) shared = undefined;
    canvas.remove();
  }, { once: true });
  let draw: ((progress: number) => void) | undefined;
  const prepare = () => {
    if (draw) return draw;
    if (parallel && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) return;
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("MetallicPaint unavailable");
    gl.useProgram(program);
    const time = gl.getUniformLocation(program, "u_time");
    const reveal = gl.getUniformLocation(program, "u_reveal");
    const light = gl.getUniformLocation(program, "u_light");
    const strength = gl.getUniformLocation(program, "u_strength");
    draw = p => {
      if (p === 0) gl.uniform1f(light, document.documentElement.classList.contains("dark") ? 0 : 1);
      const pour = 1 - (1 - p) ** 3;
      const fade = Math.max(0, (p - 0.7) / 0.3);
      gl.uniform1f(time, (p + 0.8 * pour) * DURATION / 1000);
      gl.uniform1f(reveal, pour);
      gl.uniform1f(strength, 0.88 * (1 - fade * fade * (3 - 2 * fade)));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    return draw;
  };
  return { canvas, prepare };
}

export function MetallicPaint({staticIcon=false}:{staticIcon?:boolean}) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    if (staticIcon || document.hidden || reduced.matches || localStorage.getItem("motion") === "off") return;
    const icon = image.current!;
    let frame = 0;
    let stopped = false;
    let start: number | undefined;
    let surface: typeof shared;
    const stop = () => {
      stopped = true;
      cancelAnimationFrame(frame);
      surface?.canvas.remove();
      document.removeEventListener("visibilitychange", stop);
      reduced.removeEventListener("change", stop);
    };
    const paint = (now: number) => {
      try {
        if (shared === undefined) shared = createSurface(icon);
        if (!shared || (surface && surface !== shared)) return stop();
        surface = shared;
        const draw = surface.prepare();
        if (draw) {
          if (start === undefined) {
            start = now;
            icon.after(surface.canvas);
          }
          const progress = (now - start) / DURATION;
          if (progress >= 1) return stop();
          draw(progress);
        }
        frame = requestAnimationFrame(paint);
      } catch {
        // The original transparent icon stays visible on unsupported WebViews.
        shared = null;
        stop();
      }
    };
    document.addEventListener("visibilitychange", stop);
    reduced.addEventListener("change", stop);
    void icon.decode().then(() => {
      if (!stopped) frame = requestAnimationFrame(paint);
    }, stop);
    return stop;
  }, [staticIcon]);

  return <img ref={image} className="size-full" src={appIcon} width={44} height={44} draggable={false} alt="Lgclash" />;
}
