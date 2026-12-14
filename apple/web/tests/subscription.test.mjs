import test from "node:test";
import assert from "node:assert/strict";
import { parseDocument } from "yaml";
import { profileValues, subscriptionUsage } from "../src/subscription.ts";
import { getConfiguredProxies } from "../src/views/proxyCatalog.ts";

test("the offline catalog retains a large subscription using one shared YAML mapping", () => {
  const nodes = Array.from({ length: 500 }, (_, i) => `  - {!!merge <<: *opts, name: Node-${i}}`);
  const doc = parseDocument([
    "defaults: &opts {type: socks5, server: 192.0.2.1, port: 1080}",
    "proxies:", ...nodes,
    "proxy-groups: [{name: Region, type: select, include-all-proxies: true}]",
  ].join("\n"), { merge: true });
  const { proxies } = getConfiguredProxies(profileValues(doc));
  assert.equal(proxies.Region.all.length, 500);
  assert.equal(proxies["Node-499"].type, "socks5");
});

test("repeated nested aliases remain bounded", () => {
  const copies = (name) => Array(15).fill("*" + name).join(",");
  const doc = parseDocument(`a: &a [test]\nb: &b [${copies('a')}]\nc: [${copies('b')}]`);
  assert.throws(() => profileValues(doc), /alias count/);
});

test("quota fields accept both header separators and both Unix timestamp units", () => {
  const expected = { used: 2150, total: 10000, expiresAt: 1800000000000 };
  assert.deepEqual(subscriptionUsage("UPLOAD = 150, download=2e3; Total=10000; expire=1800000000"), expected);
  assert.deepEqual(subscriptionUsage("total=10000&upload=150&download=2000&expire=1800000000000"), expected);
});

test("placeholder dates, missing counters and unlimited plans do not show bogus usage", () => {
  for (const header of [undefined, "total=150; expire=1", "total=0;download=1;upload=2", "total=1;upload=-1;download=2;expire=9999999999"]) {
    assert.deepEqual(subscriptionUsage(header), { used: 0, total: 0, expiresAt: undefined });
  }
});
