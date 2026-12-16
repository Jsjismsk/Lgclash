import assert from "node:assert/strict";
import test from "node:test";
import { reorder, swatchOffsets } from "../src/effects/palette/reorder.ts";

test("swatches follow fractional movement and give way as the dragged center crosses a gap", () => {
  assert.deepEqual(swatchOffsets(4, 1, 42, 8.5).offsets, [0, 8.5, 0, 0]);
  assert.deepEqual(swatchOffsets(4, 1, 42, 22).offsets, [0, 22, -42, 0]);
  assert.deepEqual(swatchOffsets(4, 1, 42, 80).offsets, [0, 80, -42, -42]);
  assert.deepEqual(swatchOffsets(4, 2, 36.5, -67).offsets, [36.5, 36.5, -67, 0]);
});

test("drop uses the latest pointer coordinate and clamps to the first or last slot", () => {
  const colors = ["a", "b", "c", "a"];
  const end = swatchOffsets(colors.length, 1, 42, 800);
  assert.equal(end.to, 3);
  assert.deepEqual(reorder(colors, end.from, end.to), ["a", "c", "a", "b"]);
  const start = swatchOffsets(colors.length, 2, 42, -800);
  assert.equal(start.to, 0);
  assert.deepEqual(reorder(colors, start.from, start.to), ["c", "a", "b", "a"]);
  assert.deepEqual(colors, ["a", "b", "c", "a"]);
  assert.equal(reorder(colors, 1, 1), colors);
  assert.equal(reorder(colors, 0, -1), colors);
});
