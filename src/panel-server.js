import crypto from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AttachmentStore } from "./attachments.js";
import { listSessionSummaries, readSessionMessages, searchSessionMessages } from "./codex-history.js";
import { readModelConfig, updateModelConfig } from "./model-config.js";
import { handlePanelCommandApi } from "./panel-command-api.js";
import { handlePanelCommandOptionsApi } from "./panel-command-options.js";
import { handlePanelStatusApi } from "./panel-status-api.js";
import { handleUploadApi } from "./upload-api.js";
import { createWorkspaceSnapshot, handleWorkspaceApi } from "./workspace-api.js";

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(ROOT_DIR, "..", "public");
const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8" };
const MIME = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript" };

export function createPanelServer({ config, codexClient }) {
  const token = config.panelToken || crypto.randomBytes(24).toString("hex");
  const store = new AttachmentStore({ uploadDir: config.uploadDir, maxBytes: config.uploadMaxBytes });
  const workspaceSnapshotPromise = createWorkspaceSnapshot(config);
  const server = http.createServer((request, response) => {
    handleRequest({ request, response, token, config, codexClient, workspaceSnapshotPromise, store }).catch((error) => {
      sendJson(response, 500, { error: String(error.message || error) });
    });
  });
  return {
    token,
    url: `http://${config.panelHost}:${config.panelPort}`,
    listen: () => listen(server, config),
    close: () => server.close(),
  };
}

async function handleRequest(options) {
  const { request, response, token } = options;
  const url = new URL(request.url, "http://127.0.0.1");
  if (url.pathname.startsWith("/api/")) {
    await handleApi({ ...options, url });
    return;
  }
  await serveStatic({ response, url });
}

async function handleApi(options) {
  const { request, response, url, token } = options;
  if (!isAuthorized(request, url, token)) {
    sendJson(response, 403, { error: "invalid token" });
    return;
  }
  const workspaceSnapshot = await options.workspaceSnapshotPromise;
  const workspace = await handleWorkspaceApi({ ...options, workspaceSnapshot, readJsonBody });
  if (workspace.handled) {
    sendJson(response, workspace.status, workspace.payload);
    return;
  }
  const panelCommand = await handlePanelCommandApi({ ...options, readJsonBody });
  if (panelCommand.handled) {
    sendJson(response, panelCommand.status, panelCommand.payload);
    return;
  }
  const commandOptions = await handlePanelCommandOptionsApi({ ...options, readJsonBody });
  if (commandOptions.handled) {
    sendJson(response, commandOptions.status, commandOptions.payload);
    return;
  }
  const upload = await handleUploadApi({ ...options, store: options.store });
  if (upload.handled) {
    if (upload.raw) {
      sendRaw(response, upload);
      return;
    }
    sendJson(response, upload.status, upload.payload);
    return;
  }
  const panelStatus = await handlePanelStatusApi(options);
  if (panelStatus.handled) {
    sendJson(response, panelStatus.status, panelStatus.payload);
    return;
  }
  if (url.pathname === "/api/model") {
    await handleModelApi(options);
    return;
  }
  if (request.method === "GET" && url.pathname === "/api/sessions") {
    sendJson(response, 200, { sessions: await listSessionSummaries() });
    return;
  }
  if (request.method === "GET" && url.pathname === "/api/search") {
    sendJson(response, 200, { results: await searchSessionMessages(url.searchParams.get("q")) });
    return;
  }
  await handleSessionApi(options);
}

async function handleModelApi({ request, response, config }) {
  if (request.method === "GET") {
    sendJson(response, 200, await readModelConfig(config));
    return;
  }
  if (request.method === "POST") {
    const payload = await readJsonBody(request);
    sendJson(response, 200, await updateModelConfig({ config, payload }));
    return;
  }
  sendJson(response, 405, { error: "method not allowed" });
}

async function handleSessionApi({ request, response, url, codexClient, store }) {
  const sessionMatch = url.pathname.match(/^\/api\/sessions\/([^/]+)\/messages$/u);
  if (request.method === "GET" && sessionMatch) {
    sendJson(response, 200, { messages: await readSessionMessages(sessionMatch[1]) });
    return;
  }
  if (request.method === "POST" && url.pathname === "/api/chat/stream") {
    await runPanelChatStream({ request, response, codexClient, store });
    return;
  }
  if (request.method === "POST" && url.pathname === "/api/chat") {
    sendJson(response, 200, await runPanelChat({ request, codexClient, store }));
    return;
  }
  sendJson(response, 404, { error: "not found" });
}

async function runPanelChat({ request, codexClient, store }) {
  const body = await readJsonBody(request);
  const text = String(body.message || "").trim();
  const attachments = store.resolve(body.attachments);
  if (!text) {
    throw new Error("message is required");
  }
  return codexClient.complete({
    message: text,
    codexSessionId: String(body.sessionId || ""),
    attachments,
  });
}

async function runPanelChatStream({ request, response, codexClient, store }) {
  const body = await readJsonBody(request);
  const text = String(body.message || "").trim();
  const attachments = store.resolve(body.attachments);
  if (!text) {
    sendJson(response, 400, { error: "message is required" });
    return;
  }
  startEventStream(response);
  try {
    const result = await codexClient.completeStream({
      message: text,
      codexSessionId: String(body.sessionId || ""),
      attachments,
      onEvent: (event) => sendStreamEvent({ response, event }),
    });
    sendSse(response, "done", result);
  } catch (error) {
    sendSse(response, "error", { error: String(error.message || error) });
  } finally {
    response.end();
  }
}

function isAuthorized(request, url, token) {
  const header = String(request.headers.authorization || "").replace(/^Bearer\s+/iu, "");
  return url.searchParams.get("token") === token || header === token;
}

async function serveStatic({ response, url }) {
  const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
  const filePath = path.join(PUBLIC_DIR, path.normalize(pathname));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    sendJson(response, 403, { error: "invalid path" });
    return;
  }
  const content = await fs.readFile(filePath);
  response.writeHead(200, { "Content-Type": contentType(filePath) });
  response.end(content);
}

function contentType(filePath) {
  return `${MIME[path.extname(filePath)] || "application/octet-stream"}; charset=utf-8`;
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("error", reject);
    request.on("end", () => resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")));
  });
}

function sendJson(response, status, payload) {
  response.writeHead(status, JSON_HEADERS);
  response.end(JSON.stringify(payload));
}

function sendRaw(response, payload) {
  response.writeHead(payload.status, payload.headers || {});
  response.end(payload.body);
}

function startEventStream(response) {
  response.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
  });
}

function sendStreamEvent({ response, event }) {
  if (event.type === "item.completed" && event.item?.type === "agent_message") {
    sendSse(response, "message", { text: String(event.item.text || "") });
    return;
  }
  sendSse(response, "event", { type: event.type || "unknown" });
}

function sendSse(response, event, payload) {
  response.write(`event: ${event}\n`);
  response.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function listen(server, config) {
  return new Promise((resolve) => {
    server.listen(config.panelPort, config.panelHost, resolve);
  });
}
