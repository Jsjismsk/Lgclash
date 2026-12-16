import assert from "node:assert/strict";
import test from "node:test";
import { changeColumn, connectionPage, createConnectionReader, destination, loadColumns, optionalColumns,
  removeFromFrozen, saveColumns, sortConnections } from "../src/views/connectionTraffic.ts";

const row = (id, download, upload, start = "2026-01-01T09:00:00Z") => ({ id, download, upload, start });
const snapshot = (connections, downloadTotal = 0, uploadTotal = 0) => ({ connections, downloadTotal, uploadTotal });

test("column choices preserve table order, guard the last switch and recover from blocked or corrupt storage", (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  });
  const entries = new Map();
  const storage = {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: (key) => entries.delete(key),
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  assert.deepEqual(loadColumns(), optionalColumns);
  assert.deepEqual(changeColumn(["start"], "start", false), ["start"]);
  const chosen = changeColumn(["start"], "network", true);
  assert.deepEqual(chosen, ["network", "start"]);
  assert.equal(saveColumns(chosen), true);
  assert.deepEqual(loadColumns(), chosen);
  const [key] = entries.keys();
  entries.set(key, '["start","unknown","network","start"]');
  assert.deepEqual(loadColumns(), chosen);
  for (const bad of ["[]", '["removed"]', "{}", "{"]) {
    entries.set(key, bad);
    assert.deepEqual(loadColumns(), optionalColumns);
  }
  assert.equal(saveColumns(optionalColumns), true);
  assert.equal(entries.size, 0);
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error("blocked"); } });
  assert.deepEqual(loadColumns(), optionalColumns);
  assert.equal(saveColumns(chosen), false);
});

test("paused details retain counters while the shared poller advances and closes apply only to their session", async () => {
  let time = 0;
  const read = createConnectionReader(async () => snapshot([row("a", time, 9), row("b", 0, 5)], time), () => time);
  await read();
  time = 1000;
  const live = await read();
  const paused = { session: 41, time: "09:00:01", connections: live.connections, rates: live.rates };
  time = 2000;
  const next = await read();
  assert.equal(next.traffic.downloadRate, 1000);
  assert.equal(next.connections[0].download, 2000);
  assert.equal(paused.connections[0].download, 1000);
  assert.equal(removeFromFrozen(undefined, 41, "a"), undefined);
  assert.equal(removeFromFrozen(paused, 42, "a"), paused);
  const one = removeFromFrozen(paused, 41, "a");
  assert.deepEqual(one.connections.map((item) => item.id), ["b"]);
  assert.equal(one.rates.has("a"), false);
  const none = removeFromFrozen(one, 41);
  assert.equal(none.connections.length, 0);
  assert.equal(none.rates.size, 0);
  assert.equal(live.connections.length, 2);
  assert.equal(live.rates.size, 2);
  assert.equal(next.rates.get("a").downloadRate, 1000);
});

test("table targets prefer names and bracket IPv6 addresses exactly once", () => {
  const address = (metadata) => destination({ metadata }, "unknown");
  assert.equal(address({ host: "example.org", destinationIP: "192.0.2.1", destinationPort: 443 }), "example.org:443");
  assert.equal(address({ destinationIP: "2001:db8::1", destinationPort: "53" }), "[2001:db8::1]:53");
  assert.equal(address({ host: "[::1]", destinationPort: 1080 }), "[::1]:1080");
  assert.equal(address({}), "unknown");
});

test("each live table page stays bounded and clamps when connections disappear", () => {
  const items = Array.from({ length: 2000 }, (_, i) => row(String(i), i, i));
  const sorted = sortConnections(items, new Map(), "total", true);
  const first = connectionPage(sorted, 0);
  const next = connectionPage(sorted, 1);
  assert.equal(first.pages, 34);
  assert.equal(first.rows.length, 60);
  assert.equal(first.rows[0].item.id, "1999");
  assert.equal(next.rows[0].item.id, "1939");
  assert.equal(connectionPage(sorted, 33).rows.length, 20);
  const shorter = connectionPage(sorted.slice(0, 61), 33);
  assert.equal(shorter.page, 1);
  assert.deepEqual(shorter.rows, [sorted[60]]);
  assert.deepEqual(connectionPage([], 1), { page: 0, pages: 1, rows: [] });
});

test("rates follow the ID and start time across reordered results, new rows and resets", async () => {
  let time = 100;
  let data = snapshot([row("one", 100, 10), row("two", 500, 40)], 700, 100);
  const read = createConnectionReader(() => Promise.resolve(data), () => time);
  const first = await read();
  assert.equal(first.rates.get("one").downloadRate, undefined);
  time += 2000;
  data = snapshot([row("two", 700, 20), row("one", 400, 50), row("three", 800, 10)], 1500, 140);
  const second = await read();
  assert.equal(second.rates.get("one").downloadRate, 150);
  assert.equal(second.rates.get("one").uploadRate, 20);
  assert.equal(second.rates.get("two").downloadRate, 100);
  assert.equal(second.rates.get("two").uploadRate, undefined);
  assert.equal(second.rates.get("three").downloadRate, undefined);
  assert.equal(second.traffic.downloadRate, 400);
  assert.equal(second.traffic.uploadRate, 20);
  time += 1000;
  data = snapshot([row("one", 600, 60, "2026-01-01T09:00:03Z")]);
  const reused = await read();
  assert.equal(reused.rates.get("one").downloadRate, undefined);
  assert.equal(reused.rates.size, 1);
  time += 1000;
  data = snapshot(null);
  assert.equal((await read()).rates.size, 0);
});

test("fast manual refresh, late replies and a new session cannot cause a speed spike", async () => {
  let time = 0;
  const delayed = Promise.withResolvers();
  let reply = Promise.resolve(snapshot([row("a", 0, 0)]));
  const load = () => reply;
  const now = () => time;
  const read = createConnectionReader(load, now);
  await read();
  time = 100;
  reply = Promise.resolve(snapshot([row("a", 49, 20)]));
  assert.equal((await read()).rates.get("a").downloadRate, undefined);
  reply = delayed.promise;
  const old = read();
  time = 1000;
  reply = Promise.resolve(snapshot([row("a", 100, 50)]));
  assert.equal((await read()).rates.get("a").downloadRate, 100);
  time = 1500;
  delayed.resolve(snapshot([row("a", 20, 10)]));
  await old;
  time = 2000;
  reply = Promise.resolve(snapshot([row("a", 250, 80)]));
  assert.equal((await read()).rates.get("a").downloadRate, 150);
  assert.equal((await createConnectionReader(load, now)()).rates.get("a").downloadRate, undefined);
});

test("sorts every field across the full list, keeps missing rates last and never mutates the shared response", () => {
  const items = [
    row("a", 2, 30, "2026-01-01T09:00:00+08:00"),
    row("b", 9, 10, "2026-01-01T02:30:00Z"),
    row("c", 7, 20, "2026-01-01T02:00:00Z"),
  ];
  const rates = new Map([["a", { downloadRate: 0, uploadRate: 20 }], ["c", { downloadRate: 10, uploadRate: 5 }]]);
  const ids = (order, descending = true) => sortConnections(items, rates, order, descending).map(({ item }) => item.id).join("");
  assert.equal(ids("start"), "bca");
  assert.equal(ids("start", false), "acb");
  assert.equal(ids("total"), "acb");
  assert.equal(ids("download"), "bca");
  assert.equal(ids("upload"), "acb");
  assert.equal(ids("downloadRate"), "cab");
  assert.equal(ids("downloadRate", false), "acb");
  assert.equal(ids("uploadRate"), "acb");
  assert.equal(ids("uploadRate", false), "cab");
  assert.deepEqual(items.map((item) => item.id), ["a", "b", "c"]);
});
