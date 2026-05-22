import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanOutboundText,
  containsKeyword,
  extractPlainText,
  shouldTriggerGroup,
  splitMessage,
} from "../src/message-utils.js";

test("extractPlainText strips bot mention", () => {
  const message = [
    { type: "at", data: { qq: "123" } },
    { type: "text", data: { text: " 写个脚本" } },
  ];
  assert.equal(extractPlainText(message, { selfId: "123", stripSelfMentions: true }), "写个脚本");
});

test("containsKeyword normalizes whitespace and case", () => {
  assert.equal(containsKeyword("hello Co Dex", ["codex"]), "codex");
});

test("shouldTriggerGroup honors mention policy", () => {
  assert.equal(shouldTriggerGroup({ requireMention: true }), false);
  assert.equal(shouldTriggerGroup({ requireMention: true, mentioned: true }), true);
});

test("cleanOutboundText removes common markdown", () => {
  assert.equal(cleanOutboundText("## 标题\n**内容**"), "标题\n内容");
});

test("splitMessage splits long text", () => {
  assert.deepEqual(splitMessage("aaa bbb ccc", 7), ["aaa bbb", "ccc"]);
});
