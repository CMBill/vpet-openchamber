import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bridgePath } from "../src/bridge.js";

try {
  const stale = JSON.parse(readFileSync(bridgePath(), "utf8"));
  try {
    process.kill(stale.pid, 0);
  } catch {
    rmSync(bridgePath(), { force: true });
  }
} catch {
  // No bridge file yet.
}

const dataDir = mkdtempSync(path.join(tmpdir(), "vpet-smoke-"));
const port = 18771;
const token = "smoke-token";
const child = spawn(process.execPath, ["service/main.js"], {
  cwd: fileURLToPath(new URL("..", import.meta.url)),
  env: {
    ...process.env,
    OPENCHAMBER_SERVICE_PORT: String(port),
    OPENCHAMBER_SERVICE_TOKEN: token,
    OPENCHAMBER_SERVICE_DATA_DIR: dataDir,
    OPENCHAMBER_HOST_CALLBACK_URL: "http://127.0.0.1:9",
  },
  stdio: "ignore",
});

function waitForBridge() {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const timer = setInterval(() => {
      try {
        const record = JSON.parse(readFileSync(bridgePath(), "utf8"));
        if (record.pid === child.pid) {
          clearInterval(timer);
          resolve(record);
        }
      } catch {
        if (Date.now() - started > 5000) {
          clearInterval(timer);
          reject(new Error("bridge file did not appear"));
        }
      }
    }, 50);
  });
}

try {
  const record = await waitForBridge();
  const health = await fetch(`http://127.0.0.1:${port}/health`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const vpet = await fetch(`http://127.0.0.1:${record.port}/vpet/health`, {
    headers: { Authorization: `Bearer ${record.token}` },
  });
  if (!health.ok || !vpet.ok) throw new Error(`health ${health.status} vpet ${vpet.status}`);
  child.kill();
  await new Promise((resolve) => child.once("exit", resolve));
  let refused = false;
  try {
    await fetch(`http://127.0.0.1:${record.port}/vpet/health`, {
      headers: { Authorization: `Bearer ${record.token}` },
      signal: AbortSignal.timeout(1000),
    });
  } catch {
    refused = true;
  }
  if (!refused) throw new Error("stopped service still answered");
  try {
    const leftover = JSON.parse(readFileSync(bridgePath(), "utf8"));
    if (leftover.pid === child.pid) rmSync(bridgePath(), { force: true });
  } catch {
    // The process removed its own file.
  }
  console.log("smoke ok");
} catch (error) {
  child.kill();
  console.error(error);
  process.exitCode = 1;
} finally {
  rmSync(dataDir, { recursive: true, force: true });
}
