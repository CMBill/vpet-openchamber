import { buildPrompt, presentReply } from "./text.js";
import { createTurnWatch } from "./turn.js";

const TURN_TIMEOUT_MS = 120_000;
const POLL_MS = 400;

const WAITING_TEXT = "人家还在等你点头呢，先去 OpenChamber 里看一眼那个请求吧。";
const TIMEOUT_TEXT = "想太久了，这回先不说了。";
const FAST_TEXT = "聊得太快，稍后再试";

export function mapHostError(error) {
  const code = String(error?.code || "");
  const message = String(error?.message || error || "");
  if (code === "TOO_MANY_PROMPTS" || message.includes("TOO_MANY_PROMPTS")) {
    return { http: 429, error: FAST_TEXT, code: "TOO_MANY_PROMPTS" };
  }
  if (/unknown agent/i.test(message) || code === "UNKNOWN_AGENT") {
    return { http: 400, error: "OpenCode 还没认出桌宠角色。", code: "UNKNOWN_AGENT" };
  }
  if (code === "TRUST" || /\b403\b/.test(message) || /trust/i.test(message)) {
    return { http: 403, error: "桌宠工作目录没有通过 OpenCode 的信任检查。", code: "TRUST" };
  }
  if (/no model|model not found|没有模型/i.test(message)) {
    return { http: 400, error: "OpenChamber 里还没有可用的模型。", code: "NO_MODEL" };
  }
  return { http: 502, error: `没能说上话：${message.slice(0, 300)}`, code: code || "HOST" };
}

/**
 * @param {{
 *   host: {
 *     start: (input: object) => Promise<{ sessionId: string }>,
 *     send: (sessionId: string, prompt: string) => Promise<unknown>,
 *     status: (sessionId: string) => Promise<string>,
 *     lastReply: (sessionId: string) => Promise<string | null>,
 *     stop: (sessionId: string) => Promise<unknown>,
 *   },
 *   state: { sessionId: string | null, persona: string },
 *   workspaceDir: string,
 *   recentWork: string,
 *   pet: { petName?: string, mode?: string, likability?: number | string, persona?: string, text: string, includeRecentWork?: boolean },
 *   subscribe: (sessionId: string, watch: ReturnType<import("./turn.js").createTurnWatch>) => () => void,
 *   sleep?: (ms: number) => Promise<void>,
 *   now?: () => number,
 *   timeoutMs?: number,
 * }} input
 */
export async function runChat(input) {
  const pet = input.pet;
  const persona = String(pet.persona || "");
  if (persona !== input.state.persona && input.state.sessionId) {
    await input.host.stop(input.state.sessionId).catch(() => {});
    input.state.sessionId = null;
  }
  input.state.persona = persona;

  const prompt = buildPrompt({
    petName: pet.petName,
    mode: pet.mode,
    likability: pet.likability,
    persona,
    recentWork: pet.includeRecentWork === false ? "" : input.recentWork,
    text: pet.text,
  });

  let replyBefore = null;
  if (input.state.sessionId) {
    replyBefore = await input.host.lastReply(input.state.sessionId).catch(() => null);
  }

  const watch = createTurnWatch();
  let unsubscribe = () => {};
  try {
    if (!input.state.sessionId) {
      const started = await input.host.start({
        prompt,
        directory: input.workspaceDir,
        agent: "vpet",
        title: "桌宠",
      });
      input.state.sessionId = started.sessionId;
    } else {
      await input.host.send(input.state.sessionId, prompt);
    }
    unsubscribe = input.subscribe(input.state.sessionId, watch);
    const outcome = await waitForTurn({
      watch,
      status: () => input.host.status(input.state.sessionId),
      lastReply: () => input.host.lastReply(input.state.sessionId).catch(() => null),
      replyBefore,
      sleep: input.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
      now: input.now || Date.now,
      timeoutMs: input.timeoutMs ?? TURN_TIMEOUT_MS,
    });
    if (outcome.kind === "timeout") {
      await input.host.stop(input.state.sessionId).catch(() => {});
      return { reply: TIMEOUT_TEXT };
    }
    if (outcome.kind === "waiting") return { reply: WAITING_TEXT };
    if (outcome.kind === "failed") return { reply: outcome.text || "这一轮失败了" };
    const spoken = presentReply(outcome.text);
    return { reply: spoken || "……" };
  } catch (error) {
    const mapped = mapHostError(error);
    return { error: mapped.error, code: mapped.code, http: mapped.http };
  } finally {
    unsubscribe();
  }
}

async function waitForTurn({ watch, status, lastReply, replyBefore, sleep, now, timeoutMs }) {
  const deadline = now() + timeoutMs;
  while (now() < deadline) {
    if (watch.result) return watch.result;
    const current = await status();
    if (watch.result) return watch.result;
    const reply = current === "idle" ? await lastReply() : null;
    if (watch.result) return watch.result;
    const decided = watch.acceptStatus(current, reply, replyBefore);
    if (decided) return decided;
    await sleep(POLL_MS);
  }
  return watch.result || { kind: "timeout" };
}
