const state = {
  token: new URLSearchParams(location.search).get("token") || "",
  sessions: [],
  activeSessionId: "",
  busy: false,
};

const MOBILE_QUERY = "(max-width: 820px)";

const nodes = {
  sessionList: document.querySelector("#sessionList"),
  searchResults: document.querySelector("#searchResults"),
  messages: document.querySelector("#messages"),
  activeTitle: document.querySelector("#activeTitle"),
  activeMeta: document.querySelector("#activeMeta"),
  searchInput: document.querySelector("#searchInput"),
  messageInput: document.querySelector("#messageInput"),
  sendBtn: document.querySelector("#sendBtn"),
  chatForm: document.querySelector("#chatForm"),
  refreshBtn: document.querySelector("#refreshBtn"),
  newChatBtn: document.querySelector("#newChatBtn"),
  openDrawerBtn: document.querySelector("#openDrawerBtn"),
  closeDrawerBtn: document.querySelector("#closeDrawerBtn"),
  drawerBackdrop: document.querySelector("#drawerBackdrop"),
};

nodes.refreshBtn.addEventListener("click", loadSessions);
nodes.newChatBtn.addEventListener("click", startNewChat);
nodes.openDrawerBtn.addEventListener("click", openDrawer);
nodes.closeDrawerBtn.addEventListener("click", closeDrawer);
nodes.drawerBackdrop.addEventListener("click", closeDrawer);
nodes.chatForm.addEventListener("submit", sendMessage);
nodes.sendBtn.addEventListener("click", stopIfBusy);
nodes.searchInput.addEventListener("input", debounce(searchHistory, 300));
nodes.messageInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    nodes.chatForm.requestSubmit();
  }
});

loadSessions().catch(showError);

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      "Authorization": `Bearer ${state.token}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error || `HTTP ${response.status}`);
  }
  return payload;
}

window.panelApi = api;
window.panelChat = {
  append: appendDraft,
  newChat: startNewChat,
  openHistory: openDrawer,
  sendPrompt,
  sessionId: () => state.activeSessionId,
};

async function loadSessions() {
  const payload = await api("/api/sessions");
  state.sessions = payload.sessions || [];
  renderSessions();
}

function renderSessions() {
  nodes.sessionList.replaceChildren(...state.sessions.map((session) => {
    const item = itemNode(session.title, session.updatedAt, session.id === state.activeSessionId);
    item.addEventListener("click", () => selectSessionAndClose(session));
    return item;
  }));
}

async function selectSessionAndClose(session) {
  await selectSession(session);
  closeDrawerOnMobile();
}

async function selectSession(session) {
  state.activeSessionId = session.id;
  nodes.activeTitle.textContent = session.title;
  nodes.activeMeta.textContent = session.id;
  renderSessions();
  const payload = await api(`/api/sessions/${session.id}/messages`);
  renderMessages(payload.messages || []);
}

function renderMessages(messages) {
  nodes.messages.replaceChildren(...messages.map(messageNode));
  nodes.messages.scrollTop = nodes.messages.scrollHeight;
}

function messageNode(message) {
  const wrapper = document.createElement("article");
  wrapper.className = `message ${message.role}`;
  const role = document.createElement("span");
  role.className = "role";
  role.textContent = message.role === "user" ? "你" : "Codex";
  const body = document.createElement("div");
  body.className = "messageBody";
  body.append(renderMessageContent(message.text));
  wrapper.append(role, body);
  return wrapper;
}

function renderMessageContent(text) {
  return window.renderMarkdown ? window.renderMarkdown(text) : document.createTextNode(text);
}

async function searchHistory() {
  const query = nodes.searchInput.value.trim();
  if (!query) {
    nodes.searchResults.replaceChildren();
    return;
  }
  const payload = await api(`/api/search?q=${encodeURIComponent(query)}`);
  nodes.searchResults.replaceChildren(...(payload.results || []).map(searchResultNode));
}

function searchResultNode(result) {
  const item = itemNode(result.session.title, result.message.text.slice(0, 80), false);
  item.addEventListener("click", () => selectSessionAndClose(result.session));
  return item;
}

async function sendMessage(event) {
  event.preventDefault();
  const text = nodes.messageInput.value.trim();
  if (!text || state.busy) {
    return;
  }
  if (window.panelCommands?.handleSlashCommand(text)) {
    nodes.messageInput.value = "";
    return;
  }
  await sendPrompt(text);
}

async function sendPrompt(text) {
  setBusy(true);
  const attachments = await window.panelUploads?.consume() || [];
  appendDraft(text, "user");
  nodes.messageInput.value = "";
  try {
    const assistant = appendDraft("运行中...", "assistant");
    await streamChat({ text, assistant, attachments });
    await loadSessions();
  } catch (error) {
    appendDraft(`错误: ${error.message}`, "assistant");
  } finally {
    setBusy(false);
  }
}

async function stopIfBusy(event) {
  if (!state.busy) { return; }
  event.preventDefault(); await api("/api/chat/stop", { method: "POST", body: "{}" }); appendDraft("已请求停止当前任务。", "assistant");
}

function startNewChat() {
  state.activeSessionId = "";
  nodes.activeTitle.textContent = "新会话";
  nodes.activeMeta.textContent = "发送第一条消息后创建 Codex session";
  nodes.messages.replaceChildren();
  renderSessions();
  closeDrawerOnMobile();
}

function appendDraft(text, role) {
  const node = messageNode({ role, text });
  nodes.messages.append(node);
  nodes.messages.scrollTop = nodes.messages.scrollHeight;
  return node;
}

function itemNode(title, meta, active) {
  const item = document.createElement("div");
  item.className = active ? "item active" : "item";
  const titleNode = document.createElement("div");
  titleNode.className = "itemTitle";
  titleNode.textContent = title;
  const metaNode = document.createElement("div");
  metaNode.className = "itemMeta";
  metaNode.textContent = meta || "";
  item.append(titleNode, metaNode);
  return item;
}

function setBusy(value) {
  state.busy = value;
  nodes.sendBtn.textContent = value ? "停止" : "发送";
}

function showError(error) {
  nodes.messages.textContent = `加载失败: ${error.message}`;
}

function openDrawer() {
  document.body.classList.add("drawerOpen");
}

function closeDrawer() {
  document.body.classList.remove("drawerOpen");
}

function closeDrawerOnMobile() {
  if (window.matchMedia(MOBILE_QUERY).matches) {
    closeDrawer();
  }
}

function debounce(fn, wait) {
  let timer = null;
  return () => {
    clearTimeout(timer);
    timer = setTimeout(() => fn().catch(showError), wait);
  };
}

async function streamChat({ text, assistant, attachments }) {
  const response = await fetch("/api/chat/stream", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${state.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ sessionId: state.activeSessionId, message: text, attachments }),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  await readEventStream({ response, assistant });
}

async function readEventStream({ response, assistant }) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      handleSseChunk({ chunk: buffer, assistant });
      return;
    }
    buffer = consumeSseBuffer({ buffer: buffer + decoder.decode(value, { stream: true }), assistant });
  }
}

function consumeSseBuffer({ buffer, assistant }) {
  const parts = buffer.split("\n\n");
  const tail = parts.pop() || "";
  parts.forEach((chunk) => handleSseChunk({ chunk, assistant }));
  return tail;
}

function handleSseChunk({ chunk, assistant }) {
  const event = parseSseChunk(chunk);
  if (!event.name) {
    return;
  }
  if (event.name === "message") {
    updateMessage(assistant, JSON.parse(event.data).text || "");
    return;
  }
  if (event.name === "done") {
    handleDoneEvent({ assistant, data: event.data });
    return;
  }
  if (event.name === "error") {
    throw new Error(JSON.parse(event.data).error || "stream failed");
  }
}

function handleDoneEvent({ assistant, data }) {
  const payload = JSON.parse(data);
  state.activeSessionId = payload.codexSessionId || state.activeSessionId;
  updateMessage(assistant, payload.reply || "");
}

function parseSseChunk(chunk) {
  const lines = String(chunk || "").split(/\r?\n/u);
  const name = lines.find((line) => line.startsWith("event:"))?.slice(6).trim() || "";
  const data = lines.filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).join("\n");
  return { name, data };
}

function updateMessage(node, text) {
  const body = node.querySelector(".messageBody");
  body.replaceChildren(renderMessageContent(text));
  nodes.messages.scrollTop = nodes.messages.scrollHeight;
}
