import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const CODEX_DIR = path.join(os.homedir(), ".codex");
const SESSIONS_DIR = path.join(CODEX_DIR, "sessions");
const INDEX_PATH = path.join(CODEX_DIR, "session_index.jsonl");
const MAX_SEARCH_RESULTS = 20;
const REQUEST_MARKER = "## My request for Codex:";

export async function listSessionSummaries(limit = 50) {
  const raw = await fs.readFile(INDEX_PATH, "utf8");
  const items = raw.split(/\r?\n/).map(parseIndexLine).filter(Boolean);
  const sessionFiles = await walk(SESSIONS_DIR);
  const summaries = await Promise.all(items.map((item) => enrichSessionSummary({ item, sessionFiles })));
  return summaries
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, limit)
    .map((item, index) => ({ ...item, index: index + 1 }));
}

export async function readSessionMessages(sessionId) {
  const filePath = await findSessionFile(sessionId);
  return readMessagesFromFile(filePath);
}

export async function searchSessionMessages(query) {
  const normalized = String(query || "").trim().toLowerCase();
  if (!normalized) {
    return [];
  }
  const sessions = await listSessionSummaries(100);
  const results = [];
  for (const session of sessions) {
    await collectMatches({ session, normalized, results });
    if (results.length >= MAX_SEARCH_RESULTS) {
      return results;
    }
  }
  return results;
}

async function collectMatches({ session, normalized, results }) {
  const messages = await readSessionMessages(session.id).catch(() => []);
  for (const message of messages) {
    if (message.text.toLowerCase().includes(normalized)) {
      results.push({ session, message });
    }
    if (results.length >= MAX_SEARCH_RESULTS) {
      return;
    }
  }
}

async function enrichSessionSummary({ item, sessionFiles }) {
  const filePath = findSessionPath({ sessionId: item.id, sessionFiles });
  if (!filePath) {
    throw new Error(`Codex session file not found: ${item.id}`);
  }
  const messages = await readMessagesFromFile(filePath);
  const lastInteractionAt = messages.at(-1)?.timestamp || item.updatedAt;
  return { ...item, updatedAt: lastInteractionAt };
}

async function findSessionFile(sessionId) {
  const files = await walk(SESSIONS_DIR);
  const match = findSessionPath({ sessionId, sessionFiles: files });
  if (!match) {
    throw new Error(`Codex session file not found: ${sessionId}`);
  }
  return match;
}

function findSessionPath({ sessionId, sessionFiles }) {
  return sessionFiles.find((filePath) => filePath.includes(sessionId) && filePath.endsWith(".jsonl"));
}

async function walk(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(entries.map((entry) => walkEntry(dir, entry)));
  return nested.flat();
}

function walkEntry(dir, entry) {
  const fullPath = path.join(dir, entry.name);
  return entry.isDirectory() ? walk(fullPath) : [fullPath];
}

async function readMessagesFromFile(filePath) {
  const raw = await fs.readFile(filePath, "utf8");
  return raw.split(/\r?\n/).map(parseMessageLine).filter(Boolean);
}

function parseIndexLine(line) {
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

function parseMessageLine(line) {
  if (!line.trim()) {
    return null;
  }
  const item = JSON.parse(line);
  const payload = item.payload || {};
  if (item.type !== "response_item" || payload.type !== "message") {
    return null;
  }
  if (!["user", "assistant"].includes(payload.role)) {
    return null;
  }
  const text = cleanMessageText({ role: payload.role, text: extractText(payload.content) });
  return text ? { role: payload.role, text, timestamp: item.timestamp || "" } : null;
}

function extractText(content) {
  if (!Array.isArray(content)) {
    return "";
  }
  return content.map((item) => String(item.text || "")).filter(Boolean).join("\n").trim();
}

function cleanMessageText({ role, text }) {
  if (role !== "user") {
    return text.trim();
  }
  const request = extractUserRequest(text);
  if (request) {
    return request;
  }
  return isInjectedContext(text) ? "" : text.trim();
}

function extractUserRequest(text) {
  const markerIndex = text.lastIndexOf(REQUEST_MARKER);
  if (markerIndex === -1) {
    return "";
  }
  return text.slice(markerIndex + REQUEST_MARKER.length).trim();
}

function isInjectedContext(text) {
  const trimmed = text.trim();
  return trimmed.startsWith("# AGENTS.md instructions") || trimmed.startsWith("<environment_context>");
}
