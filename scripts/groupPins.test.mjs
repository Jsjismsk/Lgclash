import assert from "node:assert/strict";
import test from "node:test";
import { createGroupPins } from "../src/groupPins.ts";

function mockStorage() {
  const values = new Map();
  return {
    values,
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
}

const groups = Object.freeze(["GLOBAL", "🇭🇰 香港", "Auto", "__proto__"].map(name =>
  Object.freeze({ name, all: Object.freeze(["node 1", "node 2"]), now: "node 2" })));
const names = list => list.map(group => group.name);

test("group pins only change display order, newest first, and preserve node selection", () => {
  const storage = mockStorage();
  const pins = createGroupPins("profile 1", storage);
  assert.equal(pins.order(groups), groups);
  pins.toggle("🇭🇰 香港");
  pins.toggle("Auto");
  assert.deepEqual(names(pins.order(groups)), ["Auto", "🇭🇰 香港", "GLOBAL", "__proto__"]);
  assert.equal(pins.order(groups)[0], groups[2]);
  assert.deepEqual(names(groups), ["GLOBAL", "🇭🇰 香港", "Auto", "__proto__"]);
  pins.toggle("Auto");
  assert.deepEqual(names(pins.order(groups)), ["🇭🇰 香港", "GLOBAL", "Auto", "__proto__"]);
  pins.toggle("🇭🇰 香港");
  assert.equal(pins.order(groups), groups);
  assert.equal(storage.values.size, 0);
});

test("group pins survive offline and live refresh, filters and profile changes by exact name", () => {
  const storage = mockStorage();
  const first = createGroupPins("one", storage);
  first.toggle("__proto__");
  first.toggle("🇭🇰 香港");
  assert.equal(first.has("🇭🇰 香港 "), false);
  assert.deepEqual(names(first.order(groups.slice(2))), ["__proto__", "Auto"]);

  const second = createGroupPins("two", storage);
  assert.equal(second.has("🇭🇰 香港"), false);
  second.toggle("Auto");
  const restored = createGroupPins("one", storage);
  assert.equal(restored.has("Auto"), false);
  const refreshed = groups.map(group => ({ ...group, now: "node 1" }));
  assert.deepEqual(names(restored.order(refreshed)), ["🇭🇰 香港", "__proto__", "GLOBAL", "Auto"]);
  assert.equal(restored.order(refreshed)[0].now, "node 1");
  assert.equal(createGroupPins("two", storage).has("Auto"), true);
});

test("local pin storage never writes profile text, sensitive names or URLs", () => {
  const storage = mockStorage();
  const url = "https://example.invalid/subscribe?token=private";
  const pins = createGroupPins(url, storage);
  pins.toggle("🇭🇰 香港");
  pins.toggle("proxies: [" + url + "]");
  const [[key, value]] = storage.values;
  assert.match(key, /^lgclash\.group-pins\.v1\.[a-f0-9]{16}$/);
  assert.match(value, /^\["[a-f0-9]{16}","[a-f0-9]{16}"\]$/);
  assert.equal(createGroupPins(url, storage).has("proxies: [" + url + "]"), true);
});

test("large group lists retain every unpinned item in the original order", () => {
  const pins = createGroupPins("long", mockStorage());
  const list = Array.from({ length: 2000 }, (_, index) => ({ name: "Group " + index }));
  const favorites = list.filter((_, index) => index % 37 === 0);
  for (const group of favorites) pins.toggle(group.name);
  const result = pins.order(list);
  const expected = [...favorites.reverse(), ...list.filter((_, index) => index % 37 !== 0)];
  assert.equal(result.length, expected.length);
  assert.ok(result.every((group, index) => group === expected[index]));
});

test("missing profiles and corrupt, blocked or full storage do not break group selection", () => {
  const storage = mockStorage();
  createGroupPins(undefined, storage).toggle("Auto");
  assert.equal(storage.values.size, 0);
  createGroupPins("broken", storage).toggle("Auto");
  const [key] = storage.values.keys();
  for (const invalid of ["{", "null", "{}", '[{},null,"Auto",7]']) {
    storage.setItem(key, invalid);
    assert.equal(createGroupPins("broken", storage).order(groups), groups);
  }
  const fail = () => { throw new Error("quota"); };
  const blocked = { getItem: fail, setItem: fail, removeItem: fail };
  const pins = createGroupPins("blocked", blocked);
  pins.toggle("Auto");
  assert.equal(createGroupPins("blocked", blocked).order(groups)[0], groups[2]);
  pins.toggle("Auto");
  assert.equal(createGroupPins("blocked", blocked).order(groups), groups);
});
