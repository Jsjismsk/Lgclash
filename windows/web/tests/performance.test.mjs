import assert from "node:assert/strict"
import test from "node:test"
import { motionBudget, rendererName, summarizeFrames } from "../src/monitorSamples.ts"
import { pacedScenes } from "../../../scripts/pacedScenes.ts"
import {
  cancelSceneFrame, requestSceneFrame, sceneFrameCount, sceneInterval, setMotionBudget, setSceneResizing,
} from "../../../src/theme/sceneFrames.ts"

test("report browser callbacks, P95 interval and decoration batches separately", () => {
  assert.equal(summarizeFrames([], 1, 0), undefined)
  const samples = [...Array(95).fill(10), ...Array(5).fill(50)]
  assert.deepEqual(summarizeFrames(samples, 2, 30), { callbacks: 50, interval: 10, effects: 15 })
  assert.equal(rendererName("ANGLE (Intel, Intel(R) UHD Graphics (0x0000A78B) Direct3D11 vs_5_0 ps_5_0, D3D11)"), "Intel(R) UHD Graphics")
  assert.equal(motionBudget("invalid"), "auto")
  assert.equal(motionBudget("smooth"), "smooth")
})

test("decorations yield to the UI under load, while idle and in the background", () => {
  for (const mode of ["auto", "eco", "smooth"]) {
    const active = sceneInterval(0, false, false, mode)
    assert.ok(active >= 1000 / 60)
    assert.ok(sceneInterval(2, false, false, mode) >= active)
    assert.ok(sceneInterval(0, false, true, mode) > active)
    assert.equal(sceneInterval(0, true, false, mode), 1000 / 6)
  }
  assert.equal(sceneInterval(0, false, true, "auto", true), 1000 / 8)
  assert.equal(sceneInterval(0, false, true, "eco", true), 1000 / 4)
  assert.equal(sceneInterval(0, false, true, "smooth", true), 1000 / 15)
  assert.ok(sceneInterval(0, true, true, "auto", true) > sceneInterval(0, true, false))
})

test("only wallpaper modules use the shared frame clock", () => {
  const { transform } = pacedScenes()
  const source = "'use client';\nrequestAnimationFrame(tick)"
  for (const path of ["src/components/liquid-glass/engine.ts", "src/components/DotGrid.jsx", "src/components/Controls.jsx"]) {
    assert.equal(transform(source, "/app/" + path), undefined)
  }
  const result = transform(source, "C:/app/src/components/backgrounds/NeonGlyphs.jsx")
  assert.ok(result.code.startsWith(source))
  assert.ok(result.code.includes("requestSceneFrame as requestAnimationFrame"))
})

test("one compositor batch, one-shot callbacks, hidden suspension, cancellation and input priority", t => {
  const win = new EventTarget(), doc = new EventTarget()
  const raf = new Map(), timers = new Map()
  let next = 0, now = 100
  win.setTimeout = fn => { timers.set(++next, fn); return next }
  win.clearTimeout = id => timers.delete(id)
  doc.hidden = false
  globalThis.window = win
  globalThis.document = doc
  globalThis.requestAnimationFrame = fn => { raf.set(++next, fn); return next }
  globalThis.cancelAnimationFrame = id => raf.delete(id)
  t.mock.method(performance, "now", () => now)
  t.after(() => {
    delete globalThis.window
    delete globalThis.document
    delete globalThis.requestAnimationFrame
    delete globalThis.cancelAnimationFrame
  })
  function tick(time) {
    now = time
    const pass = [...raf.values()]
    raf.clear()
    pass.forEach(fn => fn(now))
  }
  const paints = []
  let second
  requestSceneFrame(() => {
    paints.push("first")
    cancelSceneFrame(second)
    requestSceneFrame(() => paints.push("later"))
  })
  second = requestSceneFrame(() => paints.push("canceled"))
  requestSceneFrame(() => paints.push("third"))
  assert.equal(raf.size, 1)
  tick(100)
  assert.deepEqual(paints, ["first", "third"])
  tick(110)
  assert.equal(sceneFrameCount(), 1)
  setSceneResizing(true)
  assert.equal(raf.size, 0)
  setSceneResizing(false)
  assert.equal(raf.size, 1)
  doc.hidden = true
  doc.dispatchEvent(new Event("visibilitychange"))
  assert.equal(raf.size, 0)
  doc.hidden = false
  doc.dispatchEvent(new Event("visibilitychange"))
  win.dispatchEvent(new Event("pointerdown"))
  tick(140)
  assert.equal(paints.length, 2)
  assert.equal(timers.size, 1)
  now = 330
  for (const [id, fn] of timers) { timers.delete(id); fn() }
  tick(340)
  assert.deepEqual(paints, ["first", "third", "later"])
  setMotionBudget("eco")
  const id = requestSceneFrame(() => assert.fail("canceled"))
  cancelSceneFrame(id)
  assert.equal(raf.size + timers.size, 0)
  setMotionBudget("auto")
  requestSceneFrame(() => requestSceneFrame(() => paints.push("woke")))
  tick(31000)
  assert.equal(raf.size, 0, "idle scene should not schedule an extra compositor pass")
  assert.equal(timers.size, 1)
  win.dispatchEvent(new Event("pointermove"))
  assert.equal(timers.size, 0, "mouse movement cancels the idle timer")
  tick(31010)
  assert.equal(paints.at(-1), "woke")
  assert.equal(raf.size + timers.size, 0)
})
