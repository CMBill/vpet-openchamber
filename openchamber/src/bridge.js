import { randomBytes, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function bridgeDirectory() {
  const home = process.env.USERPROFILE || process.env.HOME || os.homedir();
  return path.join(home, ".local", "state", "vpet-openchamber");
}

export function bridgePath() {
  return path.join(bridgeDirectory(), "bridge.json");
}

export function createInstanceId() {
  return randomUUID();
}

export function createToken() {
  return randomBytes(32).toString("base64url");
}

export function writeBridge(file, record) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(record), { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmp, file);
  restrictToUser(file);
}

export function removeBridgeIfOwner(file, instanceId) {
  let current;
  try {
    current = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return false;
  }
  if (!current || current.instanceId !== instanceId) return false;
  fs.rmSync(file, { force: true });
  return true;
}

function restrictToUser(file) {
  if (process.platform !== "win32") {
    try {
      fs.chmodSync(file, 0o600);
    } catch {
      // The file is still usable by this user.
    }
    return;
  }
  const user = process.env.USERNAME;
  if (!user) return;
  const result = spawnSync(
    "icacls",
    [file, "/inheritance:r", "/grant:r", `${user}:(R,W)`],
    { windowsHide: true },
  );
  if (result.status !== 0) {
    // Ownership already limits the file to this account if icacls is unavailable.
  }
}
