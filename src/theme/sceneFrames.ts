import { FrameBudget } from "./graphics.ts";

// Schedule decoration together so a moving logo doesn't force extra full-window
// composites between wallpaper frames. Native events and UI animation stay on
// the browser's unrestricted clock. Each request is one-shot, like rAF.
const pending = new Map<number, FrameRequestCallback>();
const subscribers = new Set<(level: number) => void>();
const budget = new FrameBudget();
let serial = 0;
let raf = 0;
let timer = 0;
let next = 0;
let blockedUntil = 0;
let lastInput = 0;
let background = false;
let resizing = false;
let painting = false;
let listening = false;
let paints = 0;
export type MotionBudget = "eco" | "auto" | "smooth";
let mode: MotionBudget = "auto";

export function sceneInterval(pressure: number, inactive: boolean, idle: boolean, setting: MotionBudget = mode, longIdle = false) {
  if (longIdle && setting !== "smooth") return 1000 / (setting === "eco" || inactive ? 4 : 8);
  if (inactive) return 1000 / 6;
  if (idle) return 1000 / (setting === "eco" ? 10 : 15);
  if (setting === "eco") return 1000 / 15;
  const fps = setting === "smooth" ? [60, 40, 24] : [30, 24, 16];
  return 1000 / fps[pressure];
}

export function sceneFrameCount() {
  return paints;
}

export function setMotionBudget(setting: MotionBudget) {
  mode = setting;
  resume();
}

// In composition mode the DOM itself gets only the final resize event.
// Stop expensive draws on the native sizing signal, including on 120 Hz screens.
export function setSceneResizing(value: boolean) {
  if (resizing === value) return;
  resizing = value;
  if (value) stop();
  else if (pending.size) resume();
}

function schedule() {
  // Recurring scenes enqueue their next draw from inside the current paint.
  // Wait until all scenes are done so idle frames arm only one wake-up timer.
  if (painting || raf || timer || resizing || !pending.size || document.hidden) return;
  const wait = blockedUntil - performance.now();
  if (wait > 1) {
    timer = window.setTimeout(() => {
      timer = 0;
      schedule();
    }, wait);
  } else {
    raf = requestAnimationFrame(tick);
  }
}

function tick(now: number) {
  raf = 0;
  if (document.hidden || !pending.size) return;
  if (performance.now() < blockedUntil - 1) {
    budget.resetSample();
    schedule();
    return;
  }
  const idle = now - lastInput > 5000;
  if (!background && !idle && mode !== "eco" && budget.sample(now)) {
    for (const notify of subscribers) notify(budget.level);
  }
  if (now >= next - 1) {
    ++paints;
    const interval = sceneInterval(budget.level, background, idle, mode, now - lastInput > 30_000);
    next = (now - next >= interval ? now : next) + interval;
    // Take a snapshot so that callbacks scheduled during this batch wait for
    // the next frame, and a callback can cancel another in the same batch.
    painting = true;
    for (const id of Array.from(pending.keys())) {
      const paint = pending.get(id);
      if (!paint) continue;
      pending.delete(id);
      try { paint(now); }
      catch (error) { window.setTimeout(() => { throw error; }); }
    }
    painting = false;
  }
  if (background || idle || mode === "eco") blockedUntil = Math.max(blockedUntil, next - 10);
  schedule();
}

function stop() {
  if (raf) cancelAnimationFrame(raf);
  if (timer) window.clearTimeout(timer);
  raf = timer = next = 0;
  budget.resetSample();
}

function suspend(ms: number) {
  lastInput = performance.now();
  blockedUntil = Math.max(blockedUntil, lastInput + ms);
  budget.resetSample();
}

function resume() {
  stop();
  lastInput = performance.now();
  blockedUntil = 0;
  schedule();
}

// One listener set per WebView, installed lazily for animated themes.
function listen() {
  listening = true;
  lastInput = performance.now();
  window.addEventListener("pointermove", () => {
    const now = performance.now();
    if (!background && now - lastInput > 5000) resume();
    else lastInput = now;
  }, { passive: true });
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("blur", () => { background = true; resume(); });
  window.addEventListener("focus", () => { background = false; resume(); });
  for (const name of ["pointerdown", "keydown", "hashchange", "resize"]) {
    window.addEventListener(name, () => suspend(190), { passive: true, capture: true });
  }
  window.addEventListener("scroll", () => suspend(100), { passive: true, capture: true });
}

export function requestSceneFrame(paint: FrameRequestCallback) {
  if (!listening) listen();
  pending.set(++serial, paint);
  schedule();
  return serial;
}

export function cancelSceneFrame(id: number) {
  if (pending.delete(id) && !pending.size) stop();
}

export function subscribePressure(notify: (level: number) => void) {
  subscribers.add(notify);
  notify(budget.level);
  return () => { subscribers.delete(notify); };
}
