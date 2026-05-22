export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isCommand(text) {
  return /^\/[^\s/]+/u.test(String(text || "").trim());
}

export function parseCommand(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed.startsWith("/")) {
    return null;
  }
  const parts = trimmed.split(/\s+/);
  return { name: parts[0].slice(1).toLowerCase(), args: parts.slice(1) };
}

export function hasAtSelf(message, selfId) {
  if (!Array.isArray(message) || !selfId) {
    return false;
  }
  return message.some((item) => item?.type === "at" && String(item?.data?.qq || "") === String(selfId));
}

export function getReplyMessageId(message) {
  if (!Array.isArray(message)) {
    return "";
  }
  const segment = message.find((item) => item?.type === "reply" && item?.data?.id);
  return segment ? String(segment.data.id) : "";
}

export function extractPlainText(message, { selfId = "", stripSelfMentions = false } = {}) {
  if (typeof message === "string") {
    return message.trim();
  }
  if (!Array.isArray(message)) {
    return "";
  }
  return message.map((segment) => segmentToText(segment, selfId, stripSelfMentions)).join("").trim();
}

function segmentToText(segment, selfId, stripSelfMentions) {
  const type = String(segment?.type || "");
  const data = segment?.data || {};
  if (type === "text") {
    return String(data.text || "");
  }
  if (type === "at") {
    const qq = String(data.qq || "");
    return stripSelfMentions && selfId && qq === String(selfId) ? "" : `@${qq}`;
  }
  const labels = { image: "[图片]", record: "[语音]", video: "[视频]", file: "[文件]" };
  return labels[type] || "";
}

export function containsKeyword(text, keywords) {
  const normalized = normalizeKeyword(text);
  return (keywords || []).find((keyword) => normalized.includes(normalizeKeyword(keyword))) || "";
}

function normalizeKeyword(value) {
  return String(value || "").toLowerCase().replace(/\s+/g, "").trim();
}

export function shouldTriggerGroup(options) {
  const commandHit = options.commandMessage && (
    options.mentioned || options.repliedToBot || options.allowBareGroupCommands
  );
  if (options.keywordHit || commandHit || options.mentioned || options.repliedToBot) {
    return true;
  }
  return !options.requireMention;
}

export function cleanOutboundText(text) {
  return String(text || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/^\s*assistant\s*:\s*/i, "")
    .replace(/\r\n/g, "\n")
    .replace(/```([a-z0-9_-]+)?\n?/gi, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, "图片: $2")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)")
    .replace(/^[ \t]*#{1,6}[ \t]*/gm, "")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function splitMessage(text, limit) {
  const normalized = String(text || "").trim();
  if (!normalized) {
    return [];
  }
  if (normalized.length <= limit) {
    return [normalized];
  }
  return splitLongMessage(normalized, limit);
}

function splitLongMessage(text, limit) {
  const pieces = [];
  let remaining = text;
  while (remaining.length > limit) {
    const index = findSplitIndex(remaining, limit);
    pieces.push(remaining.slice(0, index).trim());
    remaining = remaining.slice(index).trim();
  }
  if (remaining) {
    pieces.push(remaining);
  }
  return pieces;
}

function findSplitIndex(text, limit) {
  const minIndex = Math.floor(limit / 2);
  for (const token of ["\n\n", "\n", " "]) {
    const index = text.lastIndexOf(token, limit);
    if (index >= minIndex) {
      return index;
    }
  }
  return limit;
}
