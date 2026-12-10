import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { removeBridgeIfOwner, writeBridge } from "../src/bridge.js";

test("only the owner removes the bridge file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vpet-bridge-"));
  const file = path.join(dir, "bridge.json");
  writeBridge(file, { port: 1, token: "a", instanceId: "one", pid: 1, startedAt: "t" });
  assert.equal(removeBridgeIfOwner(file, "other"), false);
  assert.equal(fs.existsSync(file), true);
  assert.equal(removeBridgeIfOwner(file, "one"), true);
  assert.equal(fs.existsSync(file), false);
});
