import assert from "node:assert/strict";
import test from "node:test";
import { createTurnWatch } from "../src/turn.js";

test("idle before the turn starts does not return the previous reply", () => {
  const watch = createTurnWatch();
  assert.equal(watch.acceptStatus("idle", "上一轮", "上一轮"), null);
  assert.equal(watch.result, null);
});

test("a changed reply while still idle is a fast turn", () => {
  const watch = createTurnWatch();
  const result = watch.acceptStatus("idle", "新的", "上一轮");
  assert.deepEqual(result, { kind: "reply", text: "新的" });
});

test("busy then idle returns the reply even when the text matches", () => {
  const watch = createTurnWatch();
  assert.equal(watch.acceptStatus("busy", null, "一样"), null);
  assert.deepEqual(watch.acceptStatus("idle", "一样", "一样"), { kind: "reply", text: "一样" });
});

test("turn-finished wins before status polling", () => {
  const watch = createTurnWatch();
  assert.deepEqual(watch.acceptEvent({ type: "turn-finished", reply: "喵" }), {
    kind: "reply",
    text: "喵",
  });
  assert.equal(watch.acceptStatus("idle", "旧的", null), watch.result);
});

test("turn-failed and waiting are visible", () => {
  const failed = createTurnWatch();
  assert.equal(failed.acceptEvent({ type: "turn-failed", message: "断了" })?.text, "断了");
  const waiting = createTurnWatch();
  waiting.acceptEvent({ type: "turn-started" });
  assert.equal(waiting.acceptStatus("waiting", null, null)?.kind, "waiting");
});
