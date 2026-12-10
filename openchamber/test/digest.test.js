import assert from "node:assert/strict";
import test from "node:test";
import { createDigest } from "../src/digest.js";

test("pet sessions and child sessions stay out of the digest", () => {
  const digest = createDigest();
  digest.note(
    { type: "turn-finished", session: { id: "pet" }, project: { directory: "D:\\pet" }, at: 1 },
    { sessionTitle: "桌宠", reply: "喵" },
    "pet",
    "D:\\pet",
  );
  digest.note(
    {
      type: "turn-finished",
      session: { id: "child", parentId: "root" },
      project: { directory: "D:\\repo" },
      at: 2,
    },
    { sessionTitle: "子任务", reply: "done" },
    "pet",
    "D:\\pet",
  );
  digest.note(
    { type: "turn-finished", session: { id: "work" }, project: { directory: "D:\\repo" }, at: 3 },
    { sessionTitle: "修解析器", reply: "改好了" },
    "pet",
    "D:\\pet",
  );
  const text = digest.text(10);
  assert.match(text, /修解析器/);
  assert.doesNotMatch(text, /桌宠/);
  assert.doesNotMatch(text, /子任务/);
});

test("a later turn clears a pending permission", () => {
  const digest = createDigest();
  digest.note(
    { type: "permission-asked", session: { id: "work" }, project: { directory: "D:\\repo" } },
    { action: "edit", resources: ["src/a.js"], message: "可以改吗" },
    "pet",
    "D:\\pet",
  );
  assert.match(digest.text(1), /edit/);
  digest.note(
    { type: "turn-started", session: { id: "work" }, project: { directory: "D:\\repo" } },
    null,
    "pet",
    "D:\\pet",
  );
  assert.doesNotMatch(digest.text(2), /edit/);
});
