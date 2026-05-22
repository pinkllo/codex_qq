import test from "node:test";
import assert from "node:assert/strict";
import { CodexClient, extractCodexReply, extractSessionId } from "../src/codex-client.js";

test("CodexClient builds prompt with context and history", () => {
  const client = new CodexClient({
    systemPrompt: "默认中文",
    codexArgs: ["exec"],
    codexModel: "",
  });
  const prompt = client.buildPrompt("你好", "来自私聊", [
    { role: "user", content: "上一问" },
    { role: "assistant", content: "上一答" },
  ]);
  assert.match(prompt, /系统要求:\n默认中文/u);
  assert.match(prompt, /QQ 上下文:\n来自私聊/u);
  assert.match(prompt, /user: 上一问/u);
  assert.match(prompt, /用户本轮消息:\n你好/u);
});

test("CodexClient appends model argument only when configured", () => {
  const client = new CodexClient({ codexArgs: ["exec"], codexModel: "gpt-test" });
  assert.deepEqual(client.buildArgs("prompt"), ["exec", "--model", "gpt-test", "prompt"]);
});

test("CodexClient passes image attachments to Codex args", () => {
  const client = new CodexClient({ codexArgs: ["exec"], codexModel: "" });
  const attachments = [{ kind: "image", name: "a.png", path: "/tmp/a.png" }];
  assert.deepEqual(client.buildArgs("prompt", "", "", attachments), ["exec", "--image", "/tmp/a.png", "prompt"]);
});

test("CodexClient includes file attachment paths in prompt", () => {
  const client = new CodexClient({ systemPrompt: "", codexArgs: ["exec"], codexModel: "" });
  const prompt = client.buildPrompt("分析", "", [], [{ kind: "file", name: "a.txt", path: "/tmp/a.txt" }]);
  assert.match(prompt, /用户上传附件:\n- file: a.txt \(\/tmp\/a.txt\)/u);
});

test("CodexClient builds resume args for a selected Codex session", () => {
  const client = new CodexClient({ codexArgs: ["exec"], codexModel: "" });
  assert.deepEqual(client.buildArgs("prompt", "/tmp/out", "019e4a00-8cb9-74d1-8b66-ec5bde1fc2b2"), [
    "exec",
    "resume",
    "--skip-git-repo-check",
    "--output-last-message",
    "/tmp/out",
    "019e4a00-8cb9-74d1-8b66-ec5bde1fc2b2",
    "prompt",
  ]);
});

test("extractCodexReply rejects empty output", () => {
  assert.throws(() => extractCodexReply("", ""), /empty output/u);
});

test("extractSessionId reads Codex stdout session id", () => {
  assert.equal(
    extractSessionId("session id: 019e4a00-8cb9-74d1-8b66-ec5bde1fc2b2"),
    "019e4a00-8cb9-74d1-8b66-ec5bde1fc2b2",
  );
});

test("extractSessionId reads Codex json thread id", () => {
  assert.equal(
    extractSessionId('{"type":"thread.started","thread_id":"019e4b47-6bf7-7582-a7a3-c31ba7ff813f"}'),
    "019e4b47-6bf7-7582-a7a3-c31ba7ff813f",
  );
});
