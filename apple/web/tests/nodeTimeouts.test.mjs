import assert from "node:assert/strict";
import test from "node:test";
import { repeatedNodeTimeouts } from "../src/views/nodeTimeouts.ts";

const timeout = (port, host, node = "relay.invalid") => ({
  time: 5000,
  message: `[TCP] dial PROXY (match GeoSite/example) 198.18.0.1:${port} --> ${host}:443 error: ${node}:4443 connect error: dial tcp 192.0.2.1:4443: i/o timeout`,
});

test("only recent independent timeouts at the same proxy yield a hint", () => {
  const a = timeout(1234, "one.invalid");
  const b = timeout(1235, "two.invalid");
  assert.equal(repeatedNodeTimeouts([a, b], 5100), true);
  assert.equal(repeatedNodeTimeouts([a, a], 5100), false);
  assert.equal(repeatedNodeTimeouts([a, timeout(1235, "two.invalid", "other.invalid")], 5100), false);
  assert.equal(repeatedNodeTimeouts([a, b], 36000), false);
  assert.equal(repeatedNodeTimeouts([a, b, { time: 5030, message: "[TCP] Failover A → B" }], 5100), false);
});
