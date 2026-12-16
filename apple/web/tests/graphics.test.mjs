import assert from "node:assert/strict";
import test from "node:test";
import { normalizeGraphicsAcceleration, probeWebGL, renderingMode, sceneRatio } from "../src/effects/graphics.ts";

test("automatic graphics respect the WebView's reported limitations", () => {
  assert.equal(normalizeGraphicsAcceleration(undefined), "auto");
  assert.equal(normalizeGraphicsAcceleration("unknown"), "auto");
  assert.equal(renderingMode("auto", "available"), "balanced");
  assert.equal(renderingMode("auto", "limited"), "static");
  assert.equal(renderingMode("on", "limited"), "full");
  assert.equal(renderingMode("on", "unavailable"), "static");
  assert.equal(renderingMode("off", "available"), "static");
});

test("a context must draw a readable pixel and is released after the probe", (t) => {
  const strict = [];
  let lost = 0;
  let readable = false;
  const original = globalThis.document;
  t.after(() => {
    if (original === undefined) delete globalThis.document;
    else globalThis.document = original;
  });
  globalThis.document = {
    createElement: () => ({
      getContext(kind, options) {
        assert.equal(kind, "webgl2");
        strict.push(options.failIfMajorPerformanceCaveat);
        return {
          clearColor() {}, clear() {}, isContextLost: () => false,
          readPixels(...args) {
            if (readable && !options.failIfMajorPerformanceCaveat) args.at(-1).set([255, 0, 255, 255]);
          },
          getExtension: () => ({ loseContext: () => lost++ }),
        };
      },
    }),
  };
  assert.equal(probeWebGL(), "unavailable");
  readable = true;
  assert.equal(probeWebGL(), "limited");
  assert.deepEqual(strict, [true, false, true, false]);
  assert.equal(lost, 4);
});

test("automatic wallpaper quality caps high-DPI work across window sizes", () => {
  for (const [w, h] of [[420, 560], [1110, 760], [3840, 2160]]) {
    const ratio = sceneRatio(w, h, false, "NeonGlyphs", 0);
    assert.ok(ratio > 0 && ratio <= 1.15);
    assert.ok(w * h * ratio ** 2 <= 230_001);
  }
});
