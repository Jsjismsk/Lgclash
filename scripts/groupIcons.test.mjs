import assert from "node:assert/strict";
import test from "node:test";
import { createIconCache, groupIconImage, groupIconUrl } from "../src/groupIcons.ts";

const icon = "https://icons.example.invalid/flag.png?k=a%2Fb";
const valid = { data: btoa('<svg xmlns="http://www.w3.org/2000/svg"><path d="M1 1h5" /></svg>') };
const settle = () => new Promise(resolve => setImmediate(resolve));

test("group icons permit public HTTPS names without credentials or fragments", () => {
  assert.equal(groupIconUrl("  " + icon + "#fragment  "), icon);
  for (const value of [undefined, 1, null, {}, "//example.invalid/a", "file:///image", "javascript:alert(1)",
    "data:image/png;base64,AAAA", "http://example.invalid", "https://user:password@example.invalid/a",
    "https://example.invalid:8443/img", "https://example.invalid\\@127.0.0.1/a", "https://127.0.0.1/a",
    "https://2130706433/a", "https://[::1]/image", "https://router.local/a", "https://lan.home.arpa/a",
    "https://lgclash.localhost/a", "https://printer.internal/a", icon + "x".repeat(2048)]) {
    assert.equal(groupIconUrl(value), undefined);
  }
});

test("data images stay isolated and reject markup, external links and oversized resources", () => {
  assert.equal(groupIconImage(valid.data), "data:image/svg+xml;base64," + valid.data);
  assert.match(groupIconImage(btoa("\x89PNG\r\n\x1a\n")), /^data:image\/png;base64,/);
  for (const body of ["<html>unauthorized</html>", "<svg><script>alert(1)</script></svg>",
    '<svg onload="alert(1)"></svg>', '<svg><use href="https://other.invalid/image" /></svg>',
    "<svg><!--x--><foreignObject></foreignObject></svg>", "GIF89a" + "a".repeat(256 * 1024)]) {
    assert.equal(groupIconImage(btoa(body)), undefined);
  }
  assert.equal(groupIconImage("%%"), undefined);
});

test("repeated icons share the in-flight request and stay cached across connection changes", async () => {
  const load = createIconCache();
  let calls = 0;
  const fetch = async () => { calls++; return valid; };
  const results = [];
  const stop = load(icon, fetch, false, result => results.push(result));
  load(icon, fetch, false, result => results.push(result));
  stop();
  await settle();
  load(icon, fetch, true, result => results.push(result));
  assert.equal(calls, 1);
  assert.equal(results.length, 2);
  assert.ok(results.every(value => value === groupIconImage(valid.data)));
});

test("negative caching prevents a poll loop and permits a fresh attempt on connect", async () => {
  const load = createIconCache();
  const results = [];
  let calls = 0;
  const fetch = async () => { if (++calls === 1) throw new Error("offline"); return valid; };
  for (const connected of [false, false, true]) {
    load(icon, fetch, connected, value => results.push(value));
    await settle();
  }
  assert.deepEqual(results, [undefined, undefined, groupIconImage(valid.data)]);
  assert.equal(calls, 2);
});

test("long lists cap concurrency, drop queued hidden rows and evict old URLs", async () => {
  const load = createIconCache();
  let active = 0, peak = 0, requests = 0;
  const fetch = async () => {
    requests++;
    peak = Math.max(peak, ++active);
    await Promise.resolve();
    active--;
    return valid;
  };
  const unmount = Array.from({ length: 300 }, (_, index) => load(icon + index, fetch, false, () => {}));
  for (const hidden of unmount.slice(150)) hidden();
  await settle();
  assert.equal(peak, 4);
  assert.equal(requests, 150);
  load(icon + 149, fetch, false, () => {});
  assert.equal(requests, 150);
  load(icon + 0, fetch, false, () => {});
  assert.equal(requests, 151);
});
