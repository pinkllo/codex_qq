import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

test("listSessionSummaries sorts by last message timestamp", async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), "codex-qq-history-"));
  const previousHome = process.env.HOME;
  process.env.HOME = home;
  try {
    await writeCodexFixture(home);
    const { listSessionSummaries } = await import(`../src/codex-history.js?home=${Date.now()}`);
    const summaries = await listSessionSummaries();
    assert.deepEqual(summaries.map((item) => item.id), ["newer-chat", "older-chat"]);
    assert.equal(summaries[0].updatedAt, "2026-05-22T12:00:00.000Z");
  } finally {
    restoreHome(previousHome);
    await fs.rm(home, { recursive: true, force: true });
  }
});

async function writeCodexFixture(home) {
  const codexDir = path.join(home, ".codex");
  const sessionsDir = path.join(codexDir, "sessions");
  await fs.mkdir(sessionsDir, { recursive: true });
  await fs.writeFile(path.join(codexDir, "session_index.jsonl"), indexContent());
  await fs.writeFile(path.join(sessionsDir, "older-chat.jsonl"), messageLine("2026-05-22T10:00:00.000Z"));
  await fs.writeFile(path.join(sessionsDir, "newer-chat.jsonl"), messageLine("2026-05-22T12:00:00.000Z"));
}

function indexContent() {
  return [
    JSON.stringify({ id: "older-chat", thread_name: "旧交互", updated_at: "2026-05-22T15:00:00.000Z" }),
    JSON.stringify({ id: "newer-chat", thread_name: "新交互", updated_at: "2026-05-22T09:00:00.000Z" }),
  ].join("\n");
}

function messageLine(timestamp) {
  return JSON.stringify({
    timestamp,
    type: "response_item",
    payload: { type: "message", role: "user", content: [{ text: "hello" }] },
  });
}

function restoreHome(previousHome) {
  if (previousHome === undefined) {
    delete process.env.HOME;
    return;
  }
  process.env.HOME = previousHome;
}
