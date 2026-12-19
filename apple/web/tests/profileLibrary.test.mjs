import test from "node:test";
import assert from "node:assert/strict";
import { listProfiles, profileNotice } from "../../../src/profileLibrary.ts";

const t = (_, english) => english;
const now = Date.UTC(2026, 11, 19);
const day = 86_400_000;

test("profile attention ignores placeholders, covers expiry and quota boundaries independently", () => {
  assert.equal(profileNotice({ expiresAt: 1, remainingPercent: undefined }, now, t), "");
  assert.equal(profileNotice({ expiresAt: now + 7 * day + 1, remainingPercent: 10.01 }, now, t), "");
  assert.equal(profileNotice({ expiresAt: now + 7 * day }, now, t), "Expires within 7 days");
  assert.equal(profileNotice({ expiresAt: now + day, remainingPercent: 10 }, now, t),
    "Expires within 24h · 10% remaining");
  assert.equal(profileNotice({ expiresAt: now, remainingPercent: 0 }, now, t), "Expired · Quota used up");
});

test("pinning and name filters keep source order and never search private content", () => {
  const items = [
    { name: "Work", content: "token", remainingPercent: 0 },
    { name: "Home", pinned: true, local: true },
    { name: "Work 2", pinned: true, overridden: true },
  ];
  const names = (filter, query = "") => listProfiles(items, filter, query, now, t).visible.map(row => row.item.name);
  assert.deepEqual(names("all"), ["Home", "Work 2", "Work"]);
  assert.deepEqual(names("remote", " woRK "), ["Work 2", "Work"]);
  assert.deepEqual(names("local"), ["Home"]);
  assert.deepEqual(names("attention"), ["Work"]);
  assert.deepEqual(names("overrides"), ["Work 2"]);
  assert.deepEqual(names("all", "token"), []);
  assert.deepEqual(items.map(item => item.name), ["Work", "Home", "Work 2"]);
});
