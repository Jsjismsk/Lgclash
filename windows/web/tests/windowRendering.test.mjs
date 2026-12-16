import assert from "node:assert/strict";
import test from "node:test";
import { FrameBudget, sceneRatio } from "../src/effects/graphics.ts";
import { isWindowResizing, subscribeWindowSizing } from "../src/effects/windowSizing.ts";

test("native dragging and resize bursts notify once per transition and clean up", (t) => {
  const host = new EventTarget();
  let next = 0;
  const pending = new Map();
  host.setTimeout = (callback) => { pending.set(++next, callback); return next; };
  host.clearTimeout = (id) => pending.delete(id);
  globalThis.window = host;
  const events = [];
  const stop = subscribeWindowSizing(() => events.push(isWindowResizing()));
  t.after(() => { stop(); delete globalThis.window; });
  const native = (detail) => host.dispatchEvent(new CustomEvent("lgclash-resizing", { detail }));
  const resize = () => host.dispatchEvent(new Event("resize"));
  native(true);
  for (let i = 0; i < 25; ++i) resize();
  assert.deepEqual(events, [true]);
  native(false);
  assert.deepEqual(events, [true, false]);
  assert.equal(pending.size, 0);
  resize();
  resize();
  assert.equal(pending.size, 1);
  pending.get(next)();
  assert.deepEqual(events, [true, false, true, false]);
  stop();
  resize();
  assert.equal(pending.size, 0);
});

test("only sustained frame delays lower quality and recovery avoids oscillation", () => {
  const budget = new FrameBudget();
  let now = 1;
  budget.sample(now);
  const ticks = (n, step) => {
    for (let i = 0; i < n; ++i) budget.sample(now += step);
  };
  ticks(1, 80);
  ticks(150, 16);
  assert.equal(budget.level, 0);
  ticks(97, 32);
  assert.equal(budget.level, 1);
  budget.resetSample();
  ticks(120, 16);
  assert.equal(budget.level, 1);
  ticks(300, 16);
  assert.equal(budget.level, 0);
});

test("4K wallpaper detail is bounded independently of the UI and graphics setting", () => {
  for (const cinematic of [false, true]) {
    const ratio = sceneRatio(3840, 2160, cinematic, "Galaxy", 0);
    assert.ok(3840 * 2160 * ratio ** 2 <= (cinematic ? 2_000_001 : 900_001));
    assert.ok(sceneRatio(3840, 2160, cinematic, "SoftAurora", 0) < ratio);
    assert.ok(sceneRatio(3840, 2160, cinematic, "Galaxy", 1) < ratio);
  }
});
