import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { getConfiguredProxies } from "../src/views/proxyCatalog.ts";
import { canTestLatency, createLatencyQueue } from "../src/views/proxyLatency.ts";

const nodes = Array.from({ length: 23 }, (_, i) => `node-${i}`);

test("a disconnected group can test configured and inline nodes before providers load", () => {
  const { proxies } = getConfiguredProxies({
    proxies: [{ name: "Local", type: "socks5" }],
    "proxy-providers": {
      local: { type: "inline", payload: [{ name: "Inline", type: "ss" }] },
      remote: { type: "http" },
    },
    "proxy-groups": [
      { name: "Unloaded", type: "select", use: ["remote"] },
      { name: "Group", type: "select", proxies: ["Local", "Unloaded", "REJECT", "Missing"], use: ["local"] },
    ],
  });
  assert.deepEqual(proxies.Group.all.filter((name) => canTestLatency(proxies, name)), ["Local", "Inline"]);
  assert.equal(canTestLatency(proxies, "Group"), true);
  assert.equal(canTestLatency({}, "Local"), false);
});

test("groups and single probes share 20 slots and deduplicate overlapping nodes", async () => {
  const started = [];
  const replies = new Map();
  const latency = createLatencyQueue((name) => {
    started.push(name);
    const reply = Promise.withResolvers();
    replies.set(name, reply);
    return reply.promise;
  });
  latency.test([...nodes.slice(0, 21), nodes[0]], "one");
  latency.test([nodes[0], nodes[1], nodes[20], nodes[21]], "two");
  latency.test([nodes[21]]);
  latency.test([nodes[22]]);
  assert.deepEqual(started, nodes.slice(0, 20));
  replies.get(nodes[1]).reject(new Error("timeout"));
  await setImmediate();
  assert.equal(latency.delays.get(nodes[1]), 0);
  assert.deepEqual(started, nodes.slice(0, 21));
  assert.deepEqual(latency.batches.get("two"), { completed: 1, total: 4, reachable: 0 });
  replies.get(nodes[0]).resolve({ delay: 42 });
  await setImmediate();
  assert.deepEqual(started, nodes.slice(0, 22));
  replies.get(nodes[2]).resolve({ delay: 67 });
  await setImmediate();
  assert.deepEqual(started, nodes);
  for (const name of nodes.slice(3)) replies.get(name).resolve({ delay: 83 });
  await setImmediate();
  assert.equal(latency.pending.size, 0);
  assert.equal(latency.delays.get(nodes[22]), 83);
  assert.deepEqual(latency.batches.get("one"), { completed: 21, total: 21, reachable: 20 });
  assert.deepEqual(latency.batches.get("two"), { completed: 4, total: 4, reachable: 3 });
});

test("leaving the proxy page drops queued tests and ignores outstanding replies", async () => {
  const started = [];
  const reply = Promise.withResolvers();
  const latency = createLatencyQueue((name) => { started.push(name); return reply.promise; });
  const leave = latency.subscribe(() => {});
  latency.test(nodes, "example");
  leave();
  reply.resolve({ delay: 75 });
  await setImmediate();
  assert.equal(latency.pending.size, 0);
  assert.equal(latency.delays.size, 0);
  assert.equal(latency.batches.size, 0);
  assert.deepEqual(started, nodes.slice(0, 20));
});

test("a fast batch repaints at the start and end, not once per node", async () => {
  const latency = createLatencyQueue(async () => ({ delay: 10 }));
  let paints = 0;
  const unsubscribe = latency.subscribe(() => ++paints);
  latency.test(Array.from({ length: 1500 }, (_, i) => "node-" + i), "fast");
  await setImmediate();
  assert.equal(latency.delays.size, 1500);
  assert.equal(latency.batches.get("fast").completed, 1500);
  assert.equal(paints, 2);
  unsubscribe();
});
