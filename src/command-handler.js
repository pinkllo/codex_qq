import { findCodexSession, listCodexSessions } from "./codex-session-index.js";
import { parseCommand } from "./message-utils.js";

const CODEX_SESSION_LIMIT = 10;

export function createCommandHandler({ stateStore, buildSessionKey, sendText, getPanelUrl }) {
  return async function handleCommand(route, text) {
    const command = parseCommand(text);
    if (!command) {
      return false;
    }
    const sessionKey = buildSessionKey(route);
    if (command.name === "ping") {
      await sendText(route, "pong");
      return true;
    }
    if (command.name === "help") {
      await sendText(route, buildHelpText());
      return true;
    }
    if (command.name === "codex") {
      await sendText(route, `Codex Web 面板:\n${await getPanelUrl()}`);
      return true;
    }
    if (command.name === "new") {
      await stateStore.createConversation(sessionKey);
      await sendText(route, "已创建并切换到新对话。");
      return true;
    }
    if (command.name === "reset") {
      await stateStore.resetSession(sessionKey);
      await sendText(route, "已清空当前对话。");
      return true;
    }
    return handleSessionCommand({ command, route, sessionKey, stateStore, sendText });
  };
}

async function handleSessionCommand(options) {
  const { command, route, sessionKey, stateStore, sendText } = options;
  if (["sessions", "history"].includes(command.name)) {
    await sendText(route, formatLocalSessions(stateStore.listConversations(sessionKey)));
    return true;
  }
  if (command.name === "use") {
    await selectLocalConversation({ command, route, sessionKey, stateStore, sendText });
    return true;
  }
  if (command.name === "codexsessions") {
    await sendText(route, formatCodexSessions(await listCodexSessions(CODEX_SESSION_LIMIT)));
    return true;
  }
  if (command.name === "resume") {
    await attachCodexConversation({ command, route, sessionKey, stateStore, sendText });
    return true;
  }
  return false;
}

async function selectLocalConversation({ command, route, sessionKey, stateStore, sendText }) {
  const selector = command.args[0];
  if (!selector) {
    await sendText(route, "用法: /use <编号>");
    return;
  }
  const conversation = await stateStore.selectConversation(sessionKey, selector);
  const message = conversation ? `已切换到对话 ${conversation.id}: ${conversation.title}` : "没有找到这个对话。";
  await sendText(route, message);
}

async function attachCodexConversation({ command, route, sessionKey, stateStore, sendText }) {
  const selector = command.args[0];
  const sessions = await listCodexSessions(CODEX_SESSION_LIMIT);
  const session = findCodexSession(sessions, selector);
  if (!session) {
    await sendText(route, "没有找到这个 Codex 历史。先用 /codexsessions 查看编号。");
    return;
  }
  await stateStore.attachCodexSession(sessionKey, session.id, session.title);
  await sendText(route, `已接入 Codex 历史: ${session.title}`);
}

function buildHelpText() {
  return [
    "可用命令:",
    "/ping - 连通性检查",
    "/help - 查看命令",
    "/codex - 打开 Codex Web 面板",
    "/new - 新建并切换 QQ 对话",
    "/reset - 清空当前 QQ 对话",
    "/sessions - 查看 QQ 对话列表",
    "/use <编号> - 切换 QQ 对话",
    "/codexsessions - 查看最近 Codex 历史",
    "/resume <编号|session_id> - 接入 Codex 历史",
  ].join("\n");
}

function formatLocalSessions(conversations) {
  if (!conversations.length) {
    return "当前没有历史对话。";
  }
  return ["QQ 历史对话:", ...conversations.map(formatLocalSession)].join("\n");
}

function formatLocalSession(conversation) {
  const active = conversation.active ? "*" : "-";
  const codex = conversation.codexSessionId ? " [Codex]" : "";
  return `${active} ${conversation.index}. ${conversation.title}${codex}`;
}

function formatCodexSessions(sessions) {
  if (!sessions.length) {
    return "没有找到 Codex 历史。";
  }
  return ["最近 Codex 历史:", ...sessions.map(formatCodexSession)].join("\n");
}

function formatCodexSession(session) {
  return `- ${session.index}. ${session.title} (${session.id})`;
}
