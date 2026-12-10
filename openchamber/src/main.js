import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createServiceHost, readSessionEventRequest } from "@openchamber/sdk";
import { bridgePath, createInstanceId, createToken, removeBridgeIfOwner, writeBridge } from "./bridge.js";
import { runChat } from "./chat.js";
import { createDigest } from "./digest.js";
import { ensureWorkspace, workspaceDirectory } from "./workspace.js";

const PORT = process.env.OPENCHAMBER_SERVICE_PORT;
const TOKEN = process.env.OPENCHAMBER_SERVICE_TOKEN;
const DATA_DIR = process.env.OPENCHAMBER_SERVICE_DATA_DIR;

if (!PORT || !TOKEN || !DATA_DIR) {
  console.error("VPet service expects OPENCHAMBER_SERVICE_PORT, OPENCHAMBER_SERVICE_TOKEN, and OPENCHAMBER_SERVICE_DATA_DIR.");
  process.exit(1);
}

const host = createServiceHost({ env: process.env });
const digest = createDigest();
const instanceId = createInstanceId();
const vpetToken = createToken();
const workspaceDir = workspaceDirectory(DATA_DIR);
const statePath = path.join(DATA_DIR, "state.json");
const state = loadState();
/** @type {Map<string, Set<ReturnType<import("./turn.js").createTurnWatch>>>} */
const watches = new Map();
let chatLock = Promise.resolve();

function loadState() {
  try {
    const parsed = JSON.parse(fs.readFileSync(statePath, "utf8"));
    return {
      sessionId: typeof parsed.sessionId === "string" ? parsed.sessionId : null,
      persona: typeof parsed.persona === "string" ? parsed.persona : "",
    };
  } catch {
    return { sessionId: null, persona: "" };
  }
}

function saveState() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${statePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ sessionId: state.sessionId, persona: state.persona }));
  fs.renameSync(tmp, statePath);
}

function bearerOk(header, expected) {
  if (!header || !header.startsWith("Bearer ")) return false;
  const given = header.slice("Bearer ".length);
  if (given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < given.length; i += 1) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

function readBody(req, limit = 256_000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error("body too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function subscribe(sessionId, watch) {
  let set = watches.get(sessionId);
  if (!set) {
    set = new Set();
    watches.set(sessionId, set);
  }
  set.add(watch);
  return () => {
    set.delete(watch);
    if (set.size === 0) watches.delete(sessionId);
  };
}

function publish(event, content) {
  digest.note(event, content, state.sessionId, workspaceDir);
  const set = watches.get(event?.session?.id);
  if (!set) return;
  const type = event.type;
  if (type === "turn-started") {
    for (const watch of set) watch.acceptEvent({ type });
  } else if (type === "turn-finished") {
    for (const watch of set) watch.acceptEvent({ type, reply: content?.reply || "" });
  } else if (type === "turn-failed") {
    for (const watch of set) watch.acceptEvent({ type, message: content?.error?.message || "" });
  }
}

const hostServer = http.createServer(async (req, res) => {
  try {
    if (!bearerOk(req.headers.authorization, TOKEN)) {
      sendJson(res, 401, { ok: false, error: "unauthorized" });
      return;
    }
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/health") {
      sendJson(res, 200, { ok: true });
      return;
    }
    if (req.method === "POST" && url.pathname === "/session-events") {
      const raw = await readBody(req);
      const parsed = readSessionEventRequest(raw);
      if (!parsed) {
        sendJson(res, 400, { ok: false, error: "not a session event" });
        return;
      }
      const { event, content } = parsed;
      setImmediate(() => {
        try {
          publish(event, content);
        } catch {
          // A bad event must not stall the next delivery.
        }
      });
      sendJson(res, 200, { ok: true });
      return;
    }
    sendJson(res, 404, { ok: false, error: "not found" });
  } catch {
    if (!res.headersSent) sendJson(res, 500, { ok: false, error: "failed" });
  }
});

const vpetServer = http.createServer(async (req, res) => {
  try {
    if (!bearerOk(req.headers.authorization, vpetToken)) {
      sendJson(res, 401, { error: "和扩展对不上暗号了，重启一下 OpenChamber 试试。", code: "UNAUTHORIZED" });
      return;
    }
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/vpet/health") {
      sendJson(res, 200, { ok: true });
      return;
    }
    if (req.method === "POST" && url.pathname === "/vpet/reset") {
      await enqueue(async () => {
        if (state.sessionId) await host.sessions.stop(state.sessionId).catch(() => {});
        state.sessionId = null;
        saveState();
      });
      sendJson(res, 200, { ok: true });
      return;
    }
    if (req.method === "POST" && url.pathname === "/vpet/settings") {
      const pet = JSON.parse(await readBody(req));
      await enqueue(async () => {
        const persona = String(pet.persona || "");
        if (persona !== state.persona && state.sessionId) {
          await host.sessions.stop(state.sessionId).catch(() => {});
          state.sessionId = null;
        }
        state.persona = persona;
        saveState();
      });
      sendJson(res, 200, { ok: true });
      return;
    }
    if (req.method === "POST" && url.pathname === "/vpet/chat") {
      const pet = JSON.parse(await readBody(req));
      const text = String(pet.text || "").trim();
      if (!text) {
        sendJson(res, 400, { error: "先说点什么吧。", code: "EMPTY" });
        return;
      }
      const result = await enqueue(() =>
        runChat({
          host: {
            start: (input) => host.sessions.start(input),
            send: (sessionId, prompt) => host.sessions.send(sessionId, prompt),
            status: async (sessionId) => (await host.sessions.status(sessionId)).status,
            lastReply: async (sessionId) => (await host.sessions.lastReply(sessionId)).reply,
            stop: (sessionId) => host.sessions.stop(sessionId),
          },
          state,
          workspaceDir,
          recentWork: digest.text(),
          subscribe,
          pet: {
            petName: pet.petName,
            mode: pet.mode,
            likability: pet.likability,
            persona: pet.persona,
            text,
            includeRecentWork: pet.includeRecentWork !== false,
          },
        }),
      );
      saveState();
      if (result.error) {
        sendJson(res, result.http || 502, { error: result.error, code: result.code });
        return;
      }
      sendJson(res, 200, { reply: result.reply });
      return;
    }
    sendJson(res, 404, { error: "not found" });
  } catch (error) {
    if (!res.headersSent) {
      const message = error?.status === 413 ? "这句话太长了。" : "扩展这边出错了。";
      sendJson(res, error?.status || 500, { error: message, code: "SERVER" });
    }
  }
});

function enqueue(job) {
  const run = chatLock.then(job, job);
  chatLock = run.then(
    () => {},
    () => {},
  );
  return run;
}

function shutdown() {
  removeBridgeIfOwner(bridgePath(), instanceId);
  hostServer.close();
  vpetServer.close();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.on("exit", () => {
  try {
    removeBridgeIfOwner(bridgePath(), instanceId);
  } catch {
    // A killed process cannot clean up; VPet checks /vpet/health.
  }
});

ensureWorkspace(workspaceDir);

hostServer.listen(Number(PORT), "127.0.0.1", () => {
  vpetServer.listen(0, "127.0.0.1", () => {
    const address = vpetServer.address();
    const port = typeof address === "object" && address ? address.port : 0;
    writeBridge(bridgePath(), {
      port,
      token: vpetToken,
      instanceId,
      pid: process.pid,
      startedAt: new Date().toISOString(),
    });
  });
});
