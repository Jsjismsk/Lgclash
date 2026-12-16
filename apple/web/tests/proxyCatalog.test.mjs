import assert from "node:assert/strict";
import test from "node:test";
import { getConfiguredProxies, policyIcon } from "../src/views/proxyCatalog.ts";
import "../../../scripts/groupIcons.test.mjs";
import "../../../scripts/groupPins.test.mjs";

test("policy icons survive live refreshes and never follow a reordered group", () => {
  const url = "https://icons.example.invalid/route.png";
  const configured = getConfiguredProxies({ "proxy-groups": [
    { name: "Manual", type: "select", icon: url, proxies: ["DIRECT"] },
    { name: "Auto", type: "url-test", icon: "file:///private", proxies: ["DIRECT"] },
  ] });
  assert.equal(configured.proxies.Manual.icon, url);
  assert.equal(configured.proxies.Auto.icon, undefined);
  assert.equal(policyIcon({ name: "Auto", type: "URLTest" }, configured), undefined);
  assert.equal(policyIcon({ name: "Manual", type: "Selector" }, configured), url);
  assert.equal(policyIcon({ name: "Remote", type: "Selector", icon: url }, configured), url);
  assert.equal(policyIcon({ name: "Manual", type: "catalog" }, configured), undefined);
});

test("expands include-all in an imported configuration before Mihomo starts", () => {
  const names = Array.from({ length: 9 }, (_, index) => `fixture-${index + 1}`);
  const profile = {
    proxies: [...names].reverse().map((name) => ({ name, type: "vless" })),
    "proxy-groups": [{ name: "Fixture", type: "select", proxies: ["DIRECT"], "include-all": true }],
    rules: ["MATCH,Fixture"],
  };

  const { nodes, proxies } = getConfiguredProxies(profile);
  assert.equal(nodes.length, 9);
  assert.deepEqual(proxies.Fixture.all, ["DIRECT", ...names]);
  assert.equal(proxies.Fixture.pendingMembers, false);
  assert.deepEqual(profile["proxy-groups"][0].proxies, ["DIRECT"]);
});

test("shows present provider nodes, assigning remaining downloads to Mihomo", () => {
  const { nodes, proxies } = getConfiguredProxies({
    proxies: [{ name: "own", type: "vless" }],
    "proxy-groups": [{
      name: "Fixture", type: "select", proxies: ["own"], "include-all-providers": true,
      "exclude-filter": "^skip", "use-position": { inline: 0 },
    }],
    "proxy-providers": {
      inline: { type: "inline", payload: [{ name: "available", type: "ss" }, { name: "skip-available", type: "ss" }] },
      remote: { type: "http" },
    },
  });

  assert.deepEqual(proxies.Fixture.all, ["available", "own"]);
  assert.equal(proxies.Fixture.pendingMembers, true);
  assert.deepEqual(nodes, ["own", "available", "skip-available"]);
});

test("keeps declared policy groups and exposes nodes when only the kernel can evaluate a filter", () => {
  const { nodes, proxies } = getConfiguredProxies({
    proxies: [{ name: "anything", type: "vless" }],
    "proxy-groups": [
      { name: "Complex", type: "select", "include-all-proxies": true, filter: "^(a+)+$" },
      { name: "GLOBAL", type: "select", proxies: ["DIRECT"] },
    ],
  });

  assert.deepEqual(proxies.Complex.all, []);
  assert.equal(proxies.Complex.pendingMembers, true);
  assert.deepEqual(proxies.GLOBAL.all, ["DIRECT"]);
  assert.deepEqual(nodes, ["anything"]);
});
