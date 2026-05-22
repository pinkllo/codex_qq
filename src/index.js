import http from "node:http";
import { AttachmentStore, saveOneBotAttachments } from "./attachments.js";
import { createCommandHandler } from "./command-handler.js";
import { CodexClient } from "./codex-client.js";
import { loadConfig } from "./config.js";
import { cleanOutboundText, containsKeyword, extractPlainText, getReplyMessageId, hasAtSelf, isCommand, shouldTriggerGroup, sleep, splitMessage } from "./message-utils.js";
import { OneBotClient } from "./onebot-client.js";
import { startPanelExposure } from "./panel-notifier.js";
import { createPanelServer } from "./panel-server.js";
import { StateStore } from "./state-store.js";

const config = loadConfig();
const stateStore = new StateStore(config.dataDir);
await stateStore.init();
const attachmentStore = new AttachmentStore({ uploadDir: config.uploadDir, maxBytes: config.uploadMaxBytes });

const codexClient = new CodexClient(config);
const onebot = new OneBotClient({
  wsUrl: config.onebotWsUrl,
  accessToken: config.onebotAccessToken,
});
const sessionChains = new Map();
const notificationCooldown = new Map();
const handleCommand = createCommandHandler({ stateStore, buildSessionKey, sendText, getPanelUrl });
const panel = createPanelServer({ config, codexClient });
let panelExposure = null;
let panelExposureStarted = false;

function log(message, ...args) {
  console.log(`[codex_qq] ${message}`, ...args);
}

function buildSessionKey(route) {
  return route.type === "group"
    ? `qq:group:${route.groupId}:user:${route.userId}`
    : `qq:user:${route.userId}`;
}

function enqueueSession(key, task) {
  const previous = sessionChains.get(key) || Promise.resolve();
  const next = previous.catch(() => {}).then(task).finally(() => {
    if (sessionChains.get(key) === next) {
      sessionChains.delete(key);
    }
  });
  sessionChains.set(key, next);
  return next;
}

function isAdmin(userId) {
  return config.admins.has(String(userId));
}

function canUserChat(route) {
  const userId = String(route.userId);
  const groupId = String(route.groupId || "");
  if (config.blockedUsers.has(userId)) {
    return false;
  }
  if (config.allowedUsers.size > 0 && !config.allowedUsers.has(userId) && !isAdmin(userId)) {
    return false;
  }
  return route.type !== "group" || config.allowedGroups.size === 0 || config.allowedGroups.has(groupId);
}

function shouldNotifyBlocked(userId) {
  const cooldownMs = 10000;
  const now = Date.now();
  const key = String(userId);
  const lastTime = notificationCooldown.get(key) || 0;
  if (now - lastTime < cooldownMs) {
    return false;
  }
  notificationCooldown.set(key, now);
  return true;
}

async function isReplyToBot(event) {
  const replyMessageId = getReplyMessageId(event.message);
  if (!replyMessageId) {
    return false;
  }
  const reply = await onebot.getMsg(replyMessageId);
  const senderId = reply?.sender?.user_id ?? reply?.user_id;
  return String(senderId || "") === String(onebot.selfId || config.botQq || "");
}

function buildContextLabel(route) {
  const sender = `${route.senderName || route.userId} (${route.userId})`;
  if (route.type === "group") {
    return `消息来自 QQ 群 ${route.groupId}，发送者 ${sender}。请用适合 QQ 的纯文本回复。`;
  }
  return `消息来自 QQ 私聊用户 ${sender}。请用适合 QQ 的纯文本回复。`;
}

async function sendText(route, text) {
  const chunks = splitMessage(text, config.maxMessageLength);
  for (let index = 0; index < chunks.length; index += 1) {
    await sendChunk(route, chunks[index], index);
    if (index < chunks.length - 1 && config.rateLimitMs > 0) {
      await sleep(config.rateLimitMs);
    }
  }
}

async function sendChunk(route, chunk, index) {
  if (route.type !== "group") {
    await onebot.sendPrivateMsg(route.userId, chunk);
    return;
  }
  const message = buildGroupMessage(route, chunk, index);
  await onebot.sendGroupMsg(route.groupId, message);
}

function buildGroupMessage(route, chunk, index) {
  const message = [];
  if (index === 0 && route.replyToId) {
    message.push({ type: "reply", data: { id: String(route.replyToId) } });
  }
  if (index === 0 && config.mentionSenderInGroup) {
    message.push({ type: "at", data: { qq: String(route.userId) } });
    message.push({ type: "text", data: { text: ` ${chunk}` } });
    return message;
  }
  message.push({ type: "text", data: { text: chunk } });
  return message;
}

async function handleInboundMessage(event) {
  const route = buildRoute(event);
  if (!route) {
    return;
  }
  const selfId = String(onebot.selfId || config.botQq || "");
  const text = extractPlainText(event.message, { selfId, stripSelfMentions: true }).trim();
  if (!text || !canUserChat(route)) {
    return;
  }
  if (await isBlockedByAdminPolicy(route)) {
    return;
  }
  if (!(await isTriggered(event, route, text, selfId))) {
    return;
  }
  if (await handleCommand(route, text)) {
    return;
  }
  await runCodexTurn(route, text);
}

function buildRoute(event) {
  const type = String(event?.message_type || "");
  const userId = String(event?.user_id || "");
  if (!["private", "group"].includes(type) || !userId) {
    return null;
  }
  if (String(onebot.selfId || config.botQq || "") === userId) {
    return null;
  }
  return {
    type,
    userId,
    groupId: String(event?.group_id || ""),
    replyToId: String(event?.message_id || ""),
    rawMessage: event?.message,
    senderName: String(event?.sender?.card || event?.sender?.nickname || userId),
  };
}

async function isBlockedByAdminPolicy(route) {
  if (!config.adminOnlyChat || isAdmin(route.userId)) {
    return false;
  }
  if (config.notifyNonAdminBlocked && shouldNotifyBlocked(route.userId)) {
    await sendText(route, "当前仅管理员可触发 Codex。");
  }
  return true;
}

async function isTriggered(event, route, text, selfId) {
  if (route.type !== "group") {
    return true;
  }
  if (["/codex", "/new", "/help"].includes(String(text || "").trim().split(/\s+/u)[0]?.toLowerCase())) {
    return true;
  }
  const options = {
    requireMention: config.requireMention,
    allowBareGroupCommands: config.allowBareGroupCommands,
    keywordHit: containsKeyword(text, config.keywordTriggers),
    mentioned: hasAtSelf(event.message, selfId || config.botQq),
    repliedToBot: await isReplyToBot(event),
    commandMessage: isCommand(text),
  };
  return shouldTriggerGroup(options);
}

async function runCodexTurn(route, text) {
  const sessionKey = buildSessionKey(route);
  await enqueueSession(sessionKey, async () => {
    const conversation = stateStore.getActiveConversation(sessionKey);
    try {
      const attachments = await saveOneBotAttachments({ message: route.rawMessage, onebot, store: attachmentStore });
      const result = await codexClient.complete({
        message: text,
        contextLabel: buildContextLabel(route),
        history: conversation.messages,
        codexSessionId: conversation.codexSessionId,
        attachments,
      });
      await persistAndSendReply(sessionKey, route, text, result);
    } catch (error) {
      log(`Codex failed for ${sessionKey}: ${String(error)}`);
      await sendText(route, `调用 Codex 失败: ${String(error.message || error)}`);
    }
  });
}

async function persistAndSendReply(sessionKey, route, text, result) {
  if (result.codexSessionId) {
    await stateStore.setActiveCodexSession(sessionKey, result.codexSessionId);
  }
  await stateStore.appendMessages(
    sessionKey,
    [{ role: "user", content: text }, { role: "assistant", content: result.reply }],
    config.localHistoryMaxMessages,
  );
  const outbound = cleanOutboundText(result.reply);
  await sendText(route, outbound || "Codex 没有返回可发送的文本。");
}

function startHealthServer() {
  const server = http.createServer((request, response) => {
    const payload = request.url === "/health"
      ? { status: "ok", service: "codex_qq" }
      : { error: "not found" };
    response.writeHead(request.url === "/health" ? 200 : 404, {
      "Content-Type": "application/json; charset=utf-8",
    });
    response.end(JSON.stringify(payload));
  });
  server.listen(config.port, config.healthHost, () => {
    log(`health server listening on http://${config.healthHost}:${config.port}/health`);
  });
  return server;
}

onebot.on("connect", async () => {
  log(`connected to OneBot: ${config.onebotWsUrl}`);
  try {
    const loginInfo = await onebot.getLoginInfo();
    log(`OneBot self id: ${loginInfo?.user_id || onebot.selfId || "unknown"}`);
  } catch (error) {
    log(`failed to fetch login info: ${String(error)}`);
  }
});

onebot.on("disconnect", () => log("disconnected from OneBot"));
onebot.on("warn", (message) => log(message));
onebot.on("message", (payload) => {
  handleInboundMessage(payload).catch((error) => log(`unhandled inbound error: ${String(error)}`));
});

const server = startHealthServer();
await panel.listen();
log(`panel listening on ${panel.url}`);
onebot.connect();

function shutdown() {
  log("shutting down");
  panelExposure?.close();
  panel.close();
  server.close();
  onebot.close();
  process.exit(0);
}

async function ensurePanelExposure() {
  if (panelExposureStarted) {
    return;
  }
  try {
    panelExposureStarted = true;
    panelExposure = await startPanelExposure({ panel, log });
    log(`panel public url: ${panelExposure.publicUrl}`);
  } catch (error) {
    panelExposureStarted = false;
    throw error;
  }
}

async function getPanelUrl() {
  await ensurePanelExposure();
  return panelExposure.publicUrl;
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
