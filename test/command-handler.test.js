import test from "node:test";
import assert from "node:assert/strict";
import { createCommandHandler } from "../src/command-handler.js";

test("/codex sends the panel URL", async () => {
  const messages = [];
  const handler = createHandler({ messages, panelUrl: "https://panel.example/?token=t" });
  const handled = await handler({ type: "private", userId: "1" }, "/codex");
  assert.equal(handled, true);
  assert.deepEqual(messages, ["Codex Web 面板:\nhttps://panel.example/?token=t"]);
});

test("/new creates a QQ conversation", async () => {
  const created = [];
  const messages = [];
  const handler = createHandler({ created, messages, panelUrl: "" });
  const handled = await handler({ type: "private", userId: "1" }, "/new");
  assert.equal(handled, true);
  assert.deepEqual(created, ["qq:user:1"]);
  assert.deepEqual(messages, ["已创建并切换到新对话。"]);
});

function createHandler({ created = [], messages = [], panelUrl }) {
  return createCommandHandler({
    buildSessionKey: (route) => `qq:user:${route.userId}`,
    getPanelUrl: async () => panelUrl,
    sendText: async (_route, text) => messages.push(text),
    stateStore: {
      createConversation: async (sessionKey) => created.push(sessionKey),
      resetSession: async () => {},
      listConversations: () => [],
    },
  });
}
