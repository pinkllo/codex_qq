import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadConfig, parseCommandLine } from "../src/config.js";

test("parseCommandLine splits plain args", () => {
  assert.deepEqual(parseCommandLine("exec --sandbox danger-full-access"), [
    "exec",
    "--sandbox",
    "danger-full-access",
  ]);
});

test("parseCommandLine preserves quoted values", () => {
  assert.deepEqual(parseCommandLine("exec --model 'gpt test'"), [
    "exec",
    "--model",
    "gpt test",
  ]);
});

test("parseCommandLine rejects unclosed quote", () => {
  assert.throws(() => parseCommandLine("exec 'broken"), /Unclosed quote/u);
});

test("loadConfig works with built-in beginner defaults", async () => {
  const previousCwd = process.cwd();
  const tempDir = await mkdtemp(path.join(tmpdir(), "codex-qq-config-"));
  process.chdir(tempDir);
  try {
    const config = loadConfig();
    assert.equal(config.onebotWsUrl, "ws://127.0.0.1:3001");
    assert.equal(config.port, 8313);
    assert.equal(config.panelPort, 8314);
    assert.equal(config.codexCommand, "codex");
    assert.equal(Object.hasOwn(config, "systemPrompt"), false);
  } finally {
    process.chdir(previousCwd);
    await rm(tempDir, { recursive: true, force: true });
  }
});
