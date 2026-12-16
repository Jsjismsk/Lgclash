import assert from "node:assert/strict";
import test from "node:test";
import { appendTrafficSample, sampleCount } from "../src/traffic.ts";

const counters = (downloadTotal, uploadTotal) => ({ downloadTotal, uploadTotal, connections: [] });

test("a manual refresh between polls does not create a spike or shift the time baseline", () => {
  const first = appendTrafficSample([], counters(20, 5), 1000);
  assert.equal(first[0].down, 0);
  const refresh = appendTrafficSample(first, counters(110, 15), 1010);
  assert.equal(refresh, first);
  const samples = appendTrafficSample(refresh, counters(220, 65), 3000);
  assert.equal(samples[1].down, 100);
  assert.equal(samples[1].up, 30);
});

test("the chart retains a bounded rolling history and never draws negative speeds", () => {
  let samples = [];
  for (let n = 1; n <= sampleCount + 2; n++) {
    samples = appendTrafficSample(samples, counters(n * 1000, n * 10), n * 1000);
  }
  assert.equal(samples.length, sampleCount);
  assert.equal(samples[0].time, 3000);
  assert.equal(samples.at(-1).up, 10);
  const reset = appendTrafficSample(samples, counters(0, 0), (sampleCount + 3) * 1000);
  assert.equal(reset.at(-1).down, 0);
  assert.equal(reset.at(-1).up, 0);
});
