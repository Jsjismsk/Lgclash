import assert from "node:assert/strict";
import test from "node:test";
import { defaultTarget, desktopNode, mobileNode, nodeLabel, sameNode, scrollPlan } from "./currentNode.ts";

test("dashboard selects the default route, follows nested changes and keeps GLOBAL separate", () => {
  const nodes = {
    GLOBAL: { type: "Selector", all: ["Asia"], now: "Asia" },
    Default: { type: "Selector", all: ["Automatic"], now: "Automatic" },
    Automatic: { type: "URLTest", all: ["Taipei", "Asia"], now: "Taipei" },
    Taipei: { type: "VLESS" }, Asia: { type: "Shadowsocks" },
  };
  const target = defaultTarget(["DOMAIN,example.org,DIRECT", "MATCH,Default"], [{ name: "Other" }]);
  assert.equal(target, "Default");
  assert.deepEqual(desktopNode(target, nodes), { name: "Taipei" });
  assert.deepEqual(desktopNode("GLOBAL", nodes), { name: "Asia" });
  nodes.Automatic.now = "Asia";
  assert.deepEqual(desktopNode(target, nodes), { name: "Asia" });
  nodes.Automatic.now = "Provider-only";
  nodes.Automatic.all = ["Provider-only"];
  assert.deepEqual(desktopNode(target, nodes), { name: "Provider-only" });
  assert.equal(defaultTarget(["FINAL, DIRECT"]), "DIRECT");
  assert.equal(defaultTarget([], [{ name: "Hidden", hidden: true }, { name: "Open" }]), "Open");
  assert.equal(defaultTarget(), "GLOBAL");
});

test("empty groups, load balancers, cycles and inherited keys never claim a selected endpoint", () => {
  const nodes = {
    GLOBAL: { type: "selector", now: "Loop" },
    Loop: { type: "selector", now: "GLOBAL" },
    Empty: { type: "fallback", all: [] },
    Spread: { type: "load-balance", now: "DIRECT" },
  };
  for (const name of ["GLOBAL", "Loop", "Empty", "COMPATIBLE", "constructor", "__proto__"]) {
    assert.equal(desktopNode(name, nodes), undefined);
  }
  assert.deepEqual(desktopNode("Spread", nodes), { balanced: true });
  const t = (zh) => zh;
  assert.equal(nodeLabel({ name: "DIRECT" }, t), "直连");
  assert.equal(nodeLabel({ name: "REJECT-DROP" }, t), "拒绝连接");
  assert.equal(nodeLabel({}, t), "暂无可用节点");
});

test("mobile group snapshots resolve a nested selector and ignore implicit GLOBAL in rule mode", () => {
  const groups = [
    { name: "GLOBAL", type: "Selector", implicit: true, selected: "DIRECT", options: ["DIRECT"] },
    { name: "Region", type: "Selector", selected: "Auto", options: ["Auto"] },
    { name: "Auto", type: "URLTest", selected: "东京", options: ["东京", "首尔"] },
  ];
  assert.deepEqual(mobileNode("rule", groups), { name: "东京" });
  assert.deepEqual(mobileNode("global", groups), { name: "DIRECT" });
  groups[2].selected = "首尔";
  assert.deepEqual(mobileNode("rule", groups), { name: "首尔" });
  assert.deepEqual(mobileNode("direct", []), { name: "DIRECT" });
});

test("only visible overflow scrolls; timing follows the measured distance", () => {
  for (const available of [0, 100, 105, 240]) assert.equal(scrollPlan(100, available), undefined);
  assert.equal(scrollPlan(320, 200).distance, 120);
  assert.ok(scrollPlan(420, 200).duration > scrollPlan(320, 200).duration);
  assert.equal(scrollPlan(320, 420), undefined);
});

test("new native snapshots preserve the current label until its value changes", () => {
  assert.equal(sameNode({ name: "东京" }, { name: "东京" }), true);
  assert.equal(sameNode({}, {}), true);
  assert.equal(sameNode({ name: "东京" }, { name: "香港" }), false);
  assert.equal(sameNode({ name: "东京" }, { balanced: true }), false);
  assert.equal(sameNode({ balanced: true }, {}), false);
});
