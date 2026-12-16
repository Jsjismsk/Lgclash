import { requestSceneFrame, cancelSceneFrame } from "./sceneFrames";
import { useEffect, useRef } from "react";
import { renderRatio } from "../components/backgrounds/renderRatio";

type Context = CanvasRenderingContext2D;
type Point = { x: number; y: number; time: number };

// Canvas equivalents of the two WebGPU scenes for Android WebViews without an adapter.
// Batch cells by their three glyphs, with a second layer for the touch ripple.
function waves(ctx: Context, w: number, h: number, t: number, touch: Point, colors: string[]) {
  const paths = [new Path2D(), new Path2D()];
  const cell = Math.max(10, Math.ceil(Math.sqrt(w * h / 3200)));
  const r = cell * 0.34;
  const age = t - touch.time;
  for (let y = cell / 2; y < h; y += cell) {
    const ripple = Math.sin(y * 0.023 + t) * 1.5;
    for (let x = cell / 2; x < w; x += cell) {
      const level = Math.sin(x * 0.018 + ripple - t * 0.7) + Math.cos(y * 0.017 + x * 0.007 - t);
      const pulse = age < 1.25 && Math.abs(Math.hypot(x - touch.x, y - touch.y) - age * 300) < 42;
      const path = paths[pulse ? 1 : 0];
      if (level > 0.5) path.rect(x - r, y - r, r * 2, r * 2);
      else if (level < -0.5) {
        path.moveTo(x, y - r);
        path.lineTo(x - r, y + r);
        path.lineTo(x + r, y + r);
        path.closePath();
      } else {
        path.moveTo(x + r, y);
        path.arc(x, y, r, 0, 2 * Math.PI);
      }
    }
  }
  for (const [i, path] of paths.entries()) {
    ctx.fillStyle = colors[i ? colors.length - 1 : 0];
    ctx.fill(path);
  }
}

function shards(ctx: Context, w: number, h: number, t: number, touch: Point, colors: string[]) {
  const r = Math.min(w * 0.38, h * 0.23);
  const pulse = Math.max(0, 1 - (t - touch.time)) ** 2;
  ctx.lineWidth = 0.8;
  for (let i = 0; i < 280; i++) {
    const u = i * 2.39996 + t * 0.28;
    const v = i * 1.17 + t * 0.8;
    const depth = (1 + Math.cos(v)) / 2;
    const radius = r * (1 + Math.sin(v) * 0.3 + pulse * 0.35);
    const x = w / 2 + Math.cos(u) * radius;
    const y = h / 2 + Math.sin(2 * u) * radius * 1.32;
    const size = (0.045 + depth * 0.1) * r;
    const angle = u * 2 + Math.sin(v) * 0.55;
    const dx = Math.cos(angle) * size, dy = Math.sin(angle) * size;
    ctx.beginPath();
    ctx.moveTo(x - dx, y - dy);
    ctx.lineTo(x + dy * 0.24, y - dx * 0.24);
    ctx.lineTo(x + dx, y + dy);
    ctx.lineTo(x - dy * 0.24, y + dx * 0.24);
    ctx.closePath();
    ctx.fillStyle = colors[i % colors.length];
    ctx.globalAlpha = 0.12 + depth * 0.45;
    ctx.fill();
    ctx.strokeStyle = colors[0];
    ctx.stroke();
  }
}

export default function CanvasScene({ name, colors, dpr }: {
  name: "AeroShards" | "ShapeWaves"; colors: string[]; dpr?: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const draw = name === "ShapeWaves" ? waves : shards;
    let width = 0, height = 0, frame = 0;
    const touch = { x: 0, y: 0, time: -2 };
    const press = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height || e.clientX < rect.left || e.clientX > rect.right ||
        e.clientY < rect.top || e.clientY > rect.bottom) return;
      touch.x = (e.clientX - rect.left) * width / rect.width;
      touch.y = (e.clientY - rect.top) * height / rect.height;
      touch.time = performance.now() / 1000;
    };
    const sizeCanvas = () => {
      const previousWidth = width, previousHeight = height;
      width = Math.max(1, canvas.clientWidth);
      height = Math.max(1, canvas.clientHeight);
      if (width === previousWidth && height === previousHeight) return;
      const scale = renderRatio(width, height, dpr, 1.5);
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    };
    const resize = new ResizeObserver(sizeCanvas);
    const render = (now: number) => {
      ctx.clearRect(0, 0, width, height);
      draw(ctx, width, height, now / 1000, touch, colors);
      frame = requestSceneFrame(render);
    };
    const visibility = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        if (!frame) frame = requestSceneFrame(render);
      } else {
        cancelSceneFrame(frame);
        frame = 0;
      }
    });
    visibility.observe(canvas);
    resize.observe(canvas);
    window.addEventListener("pointerdown", press, { passive: true });
    // A tile can start just outside the viewport. Paint once before the
    // visibility observer pauses it so the frozen preview has real pixels.
    sizeCanvas();
    render(performance.now());
    return () => {
      cancelSceneFrame(frame);
      visibility.disconnect();
      resize.disconnect();
      window.removeEventListener("pointerdown", press);
    };
  }, [name, colors, dpr]);
  return <canvas ref={ref} className="size-full" />;
}
