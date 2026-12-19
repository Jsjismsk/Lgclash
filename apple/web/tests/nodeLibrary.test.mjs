import { test } from "node:test";
import assert from "node:assert/strict";
import { groupResults, isProxyEndpoint } from "../../../src/nodeLibrary.ts";

const names = ["Region", "DIRECT", "Slow", "Other", "Down", "First", "Second", "Missing", "Refuse"];
const types = new Map([["Region", "URLTest"], ["DIRECT", "Direct"], ["Missing", undefined], ["Refuse", "Reject"]]);
const type = name => types.has(name) ? types.get(name) : "Shadowsocks";
const data = new Map([["Region", 9], ["DIRECT", 1], ["Slow", 400], ["Down", -1], ["First", 50], ["Second", 50], ["Missing", 5], ["Refuse", 0]]);
const favorites = new Set(["Slow", "Other", "Refuse"]);
const view = key => groupResults(names, type, data, favorites, key);

test("ranks actual replies stably and never suggests a policy or builtin", () => {
  assert.deepEqual(view("source").rows, names);
  assert.deepEqual(view("latency").rows, ["First", "Second", "Slow", "Region", "DIRECT", "Other", "Missing", "Refuse", "Down"]);
  assert.equal(view("source").fastest, "First");
  assert.equal(view("source").reachable, 3);
  assert.deepEqual(view("failed").failures, ["Down"]);
  assert.equal(view("failed").fastest, undefined);
  assert.equal(isProxyEndpoint("Immediate", "Load-Balance"), false);
  assert.equal(isProxyEndpoint("DIRECT", "Socks5"), false);
  assert.equal(isProxyEndpoint("Unknown", undefined), false);
});

test("the favorites shortcut is scoped to the visible favorites and group", () => {
  assert.deepEqual(view("favorites").rows, ["Slow", "Other", "Refuse"]);
  assert.equal(view("favorites").fastest, "Slow");
  const empty = groupResults(["Other", "DIRECT"], type, data, favorites, "favorites");
  assert.equal(empty.fastest, undefined);
  assert.equal(empty.favoriteCount, 1);
  assert.deepEqual(empty.failures, []);
});
