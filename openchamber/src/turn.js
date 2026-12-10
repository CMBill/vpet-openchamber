// Waits until the turn we just sent has actually started, so a still-idle
// session cannot hand back the previous reply.

export function createTurnWatch() {
  let started = false;
  /** @type {{ kind: "reply", text: string } | { kind: "failed", text: string } | { kind: "waiting" } | null} */
  let result = null;

  return {
    get result() {
      return result;
    },
    /** @param {{ type: string, reply?: string, message?: string }} event */
    acceptEvent(event) {
      if (result) return result;
      if (event.type === "turn-started") {
        started = true;
        return null;
      }
      if (event.type === "turn-finished") {
        result = { kind: "reply", text: event.reply ?? "" };
        return result;
      }
      if (event.type === "turn-failed") {
        result = { kind: "failed", text: event.message || "这一轮失败了" };
        return result;
      }
      return null;
    },
    /**
     * @param {"idle" | "busy" | "waiting"} status
     * @param {string | null} lastReply
     * @param {string | null} replyBefore
     */
    acceptStatus(status, lastReply, replyBefore) {
      if (result) return result;
      if (status === "busy") {
        started = true;
        return null;
      }
      if (!started) {
        if (status === "idle" && lastReply && lastReply !== replyBefore) {
          result = { kind: "reply", text: lastReply };
          return result;
        }
        return null;
      }
      if (status === "waiting") {
        result = { kind: "waiting" };
        return result;
      }
      if (status === "idle") {
        result = { kind: "reply", text: lastReply ?? "" };
        return result;
      }
      return null;
    },
  };
}
