import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const DEFAULT_LIMIT = 10;

export async function listCodexSessions(limit = DEFAULT_LIMIT) {
  const indexPath = path.join(os.homedir(), ".codex", "session_index.jsonl");
  const raw = await fs.readFile(indexPath, "utf8");
  const sessions = raw.split(/\r?\n/)
    .map(parseLine)
    .filter(Boolean)
    .sort((left, right) => String(right.updatedAt).localeCompare(String(left.updatedAt)));
  return sessions.slice(0, limit).map((session, index) => ({ ...session, index: index + 1 }));
}

export function findCodexSession(sessions, selector) {
  const value = String(selector || "").trim();
  if (!value) {
    return null;
  }
  const byIndex = sessions[Number.parseInt(value, 10) - 1];
  return sessions.find((session) => session.id === value) || byIndex || null;
}

function parseLine(line) {
  if (!line.trim()) {
    return null;
  }
  const item = JSON.parse(line);
  return {
    id: String(item.id || ""),
    title: String(item.thread_name || "未命名会话"),
    updatedAt: String(item.updated_at || ""),
  };
}
