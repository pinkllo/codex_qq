import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { StateStore } from "../src/state-store.js";

test("StateStore creates and switches conversations", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "codex-qq-state-"));
  const store = new StateStore(dir);
  await store.init();
  await store.appendMessages("qq:user:1", [{ role: "user", content: "第一段历史" }], 10);
  const created = await store.createConversation("qq:user:1");
  assert.equal(created.id, "2");
  assert.equal(store.getMessages("qq:user:1").length, 0);
  await store.selectConversation("qq:user:1", "2");
  assert.equal(store.getActiveConversation("qq:user:1").id, "2");
});

test("StateStore attaches a Codex session as a selectable conversation", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "codex-qq-state-"));
  const store = new StateStore(dir);
  await store.init();
  const conversation = await store.attachCodexSession("qq:user:1", "session-id", "旧会话");
  const listed = store.listConversations("qq:user:1").find((item) => item.codexSessionId === "session-id");
  assert.equal(conversation.codexSessionId, "session-id");
  assert.equal(listed.title, "旧会话");
});
