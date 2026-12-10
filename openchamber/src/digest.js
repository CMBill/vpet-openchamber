const MAX_FINISHED = 5;
const SNIPPET = 180;
const PENDING_TTL_MS = 30 * 60 * 1000;

export function createDigest() {
  /** @type {{ sessionId: string, title: string, directory: string, reply: string, at: number }[]} */
  const finished = [];
  /** @type {Map<string, { sessionId: string, kind: "permission" | "question", summary: string, at: number }>} */
  const pending = new Map();

  function dropSession(sessionId) {
    pending.delete(sessionId);
    for (let i = finished.length - 1; i >= 0; i -= 1) {
      if (finished[i].sessionId === sessionId) finished.splice(i, 1);
    }
  }

  return {
    /**
     * @param {string | null} petSessionId
     * @param {string | null} workspaceDir
     */
    note(event, content, petSessionId, workspaceDir) {
      const sessionId = event?.session?.id;
      if (!sessionId) return;
      if (sessionId === petSessionId) return;
      const directory = event.project?.directory ?? "";
      if (workspaceDir && directory && sameDir(directory, workspaceDir)) return;
      if (event.session?.parentId) return;

      const type = event.type;
      if (
        type === "turn-started" ||
        type === "turn-finished" ||
        type === "turn-failed" ||
        type === "session-archived" ||
        type === "session-deleted"
      ) {
        pending.delete(sessionId);
      }
      if (type === "session-archived" || type === "session-deleted") {
        dropSession(sessionId);
        return;
      }
      if (type === "turn-finished") {
        finished.unshift({
          sessionId,
          title: content?.sessionTitle || "未命名会话",
          directory,
          reply: snippet(content?.reply || ""),
          at: event.at || Date.now(),
        });
        finished.splice(MAX_FINISHED);
        return;
      }
      if (type === "permission-asked") {
        const action = content?.action || "权限";
        const resources = Array.isArray(content?.resources) ? content.resources.join(", ") : "";
        const message = content?.message ? `：${snippet(content.message)}` : "";
        pending.set(sessionId, {
          sessionId,
          kind: "permission",
          summary: `${action}${resources ? ` ${resources}` : ""}${message}`,
          at: Date.now(),
        });
        return;
      }
      if (type === "question-asked") {
        const ask = content?.ask;
        const title = ask?.title || ask?.id || "一个问题";
        pending.set(sessionId, {
          sessionId,
          kind: "question",
          summary: String(title),
          at: Date.now(),
        });
      }
    },
    text(now = Date.now()) {
      for (const [id, item] of pending) {
        if (now - item.at > PENDING_TTL_MS) pending.delete(id);
      }
      const lines = [];
      if (finished.length > 0) {
        lines.push("最近完成的编码会话：");
        for (const item of finished) {
          const where = item.directory ? `（${item.directory}）` : "";
          const reply = item.reply ? `：${item.reply}` : "";
          lines.push(`- ${item.title}${where}${reply}`);
        }
      }
      if (pending.size > 0) {
        lines.push("还在等主人处理：");
        for (const item of pending.values()) {
          const label = item.kind === "permission" ? "权限" : "提问";
          lines.push(`- ${label}：${item.summary}`);
        }
      }
      return lines.join("\n");
    },
  };
}

function sameDir(a, b) {
  return a.replace(/[\\/]+$/, "").toLowerCase() === b.replace(/[\\/]+$/, "").toLowerCase();
}

function snippet(text) {
  const flat = String(text).replace(/\s+/g, " ").trim();
  if (flat.length <= SNIPPET) return flat;
  return `${flat.slice(0, SNIPPET)}…`;
}
