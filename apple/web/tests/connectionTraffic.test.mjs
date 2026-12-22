import assert from "node:assert/strict";
import test from "node:test";
import { createConnectionReader } from "../src/views/connectionTraffic.ts";

import { orderRows, trafficValue } from "../../../src/connectionRates.ts";

const row = (id, download, upload, start = "2026-01-01T09:00:00Z") => ({ id, download, upload, start });
const snapshot = (connections, downloadTotal = 0, uploadTotal = 0) => ({ connections, downloadTotal, uploadTotal });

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
  const ids = (order, descending = true) => orderRows(items, item=>trafficValue(item,rates.get(item.id),order,Date.parse(item.start)),descending).map(item => item.id).join("");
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

test("header sorting compares numbers, orders host names naturally, and keeps unavailable values last", () => {
  const names=["host10","host2","","host1",undefined];
  assert.deepEqual(orderRows(names,v=>v,false),["host1","host2","host10","",undefined]);
  assert.deepEqual(orderRows(names,v=>v,true),["host10","host2","host1","",undefined]);
  const values=[NaN, 1048576, 0, 10240, undefined];
  assert.deepEqual(orderRows(values,v=>v,true),[1048576,10240,0,NaN,undefined]);
  assert.deepEqual(orderRows(values,v=>v,false),[0,10240,1048576,NaN,undefined]);
  const mixed=Array.from({length:10000},(_,i)=>({id:i,bytes:i%10}));
  let reads=0;
  const ordered=orderRows(mixed,r=>{reads++;return r.bytes},true);
  assert.equal(reads,10000);
  assert.equal(ordered[1].id,19);
  assert.equal(ordered.at(-1).id,9990);
});
