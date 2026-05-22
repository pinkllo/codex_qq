import test from "node:test";
import assert from "node:assert/strict";
import { handlePanelCommandApi, listPanelCommands } from "../src/panel-command-api.js";

test("listPanelCommands marks implemented and detected commands", async () => {
  const commands = await listPanelCommands({ codexCommand: "codex" });
  const byName = new Map(commands.map((command) => [command.name, command]));
  assert.equal(byName.get("/model")?.status, "ready");
  assert.equal(byName.get("/status")?.action, "server:status");
  assert.equal(byName.get("/permissions")?.status, "ready");
  assert.equal(byName.get("/permissions")?.presentation, "options");
  assert.equal(byName.get("/mcp")?.status, "ready");
});

test("handlePanelCommandApi runs converted permissions command", async () => {
  const result = await handlePanelCommandApi({
    request: { method: "POST" },
    url: new URL("http://panel.test/api/commands/run"),
    readJsonBody: async () => ({ command: "/permissions" }),
    config: { codexArgs: ["exec", "--sandbox", "workspace-write"], codexCommand: "codex", codexWorkdir: "/tmp" },
    codexClient: { activeCount: () => 0, stopActive: () => 0 },
  });
  assert.equal(result.status, 200);
  assert.match(result.payload.lines.join("\n"), /sandbox=workspace-write/u);
});
