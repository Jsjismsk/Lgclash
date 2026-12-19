import test from "node:test";
import assert from "node:assert/strict";
import { breakdown, canonicalHost, meanDuration } from "../../../src/connectionInsights.ts";

test("host totals cover the complete filtered list without merging suffixes or counting headers", () => {
  const records = [
    { target: "Example.net.", upload: 2, download: 1024 },
    { target: "example.net", upload: 20, download: 1, failed: true },
    { target: "sub.example.net", upload: 1024, download: 12345 },
    { target: "__proto__", upload: -2, download: NaN },
    { target: "", upload: 0 },
    { target: "2001:DB8::1", upload: 1 },
  ];
  const key = item => canonicalHost(item.target);
  const { total, ranked } = breakdown(records, key, item => item, "traffic");
  assert.equal(total.count, records.length);
  assert.equal(total.upload, 1047);
  assert.equal(total.download, 13370);
  assert.equal(total.failures, 1);
  assert.equal(ranked.length, 5);
  assert.equal(ranked[0].key, "sub.example.net");
  const byCount = breakdown(records, key, item => item, "count").ranked;
  assert.equal(byCount[0].key, "example.net");
  assert.equal(byCount[0].count, 2);
  assert.equal(records.filter(record => key(record) === byCount[0].key).length, 2);
  assert.equal(key(records[5]), "2001:db8::1");
});

test("DNS ranking uses measured durations, including zero, and puts missing data last", () => {
  const items = [
    { kind: "A", duration: 0 }, { kind: "A", duration: 80 }, { kind: "A" },
    { kind: "AAAA", duration: 52 }, { kind: "TXT", duration: -1, failed: true },
  ];
  const { total, ranked } = breakdown(items, row => row.kind, item => item, "duration");
  assert.deepEqual(ranked.map(item => item.key), ["AAAA", "A", "TXT"]);
  assert.equal(meanDuration(ranked[1]), 40);
  assert.equal(meanDuration(ranked[2]), undefined);
  assert.equal(meanDuration(total), 44);
  assert.equal(total.failures, 1);
  assert.equal(breakdown([], () => "", item => item, "count").ranked.length, 0);
});
