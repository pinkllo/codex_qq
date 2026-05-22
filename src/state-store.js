import fs from "node:fs/promises";
import path from "node:path";

const STATE_FILE = "session-state.json";
const DEFAULT_CONVERSATION_ID = "1";
const TITLE_LENGTH = 24;

export class StateStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.filePath = path.join(dataDir, STATE_FILE);
    this.state = { routes: {}, sessions: {} };
  }

  async init() {
    await fs.mkdir(this.dataDir, { recursive: true });
    try {
      const raw = await fs.readFile(this.filePath, "utf8");
      this.state = normalizeState(JSON.parse(raw));
    } catch (error) {
      if (error.code !== "ENOENT") {
        throw error;
      }
      await this.save();
    }
  }

  getMessages(routeKey) {
    return [...this.getActiveConversation(routeKey).messages];
  }

  getActiveConversation(routeKey) {
    const route = this.getRoute(routeKey);
    return route.conversations[route.activeConversationId];
  }

  listConversations(routeKey) {
    const route = this.getRoute(routeKey);
    return Object.values(route.conversations)
      .sort((left, right) => right.updatedAt - left.updatedAt)
      .map((conversation, index) => ({
        ...conversation,
        index: index + 1,
        active: conversation.id === route.activeConversationId,
      }));
  }

  async createConversation(routeKey) {
    const route = this.getRoute(routeKey);
    const id = String(route.nextConversationId);
    route.nextConversationId += 1;
    route.activeConversationId = id;
    route.conversations[id] = createConversation(id);
    await this.save();
    return route.conversations[id];
  }

  async selectConversation(routeKey, selector) {
    const route = this.getRoute(routeKey);
    const conversation = this.findConversation(route, selector);
    if (!conversation) {
      return null;
    }
    route.activeConversationId = conversation.id;
    conversation.updatedAt = Date.now();
    await this.save();
    return conversation;
  }

  async attachCodexSession(routeKey, codexSessionId, title = "") {
    const route = this.getRoute(routeKey);
    const id = String(route.nextConversationId);
    route.nextConversationId += 1;
    route.activeConversationId = id;
    route.conversations[id] = createConversation(id, { codexSessionId, title });
    await this.save();
    return route.conversations[id];
  }

  async setActiveCodexSession(routeKey, codexSessionId) {
    const conversation = this.getActiveConversation(routeKey);
    conversation.codexSessionId = codexSessionId;
    conversation.updatedAt = Date.now();
    await this.save();
  }

  async appendMessages(routeKey, messages, maxMessages) {
    const conversation = this.getActiveConversation(routeKey);
    conversation.messages = [...conversation.messages, ...messages].slice(-maxMessages);
    conversation.title = conversation.title || titleFromMessages(conversation.messages);
    conversation.updatedAt = Date.now();
    await this.save();
  }

  async resetSession(routeKey) {
    const conversation = this.getActiveConversation(routeKey);
    conversation.messages = [];
    conversation.codexSessionId = "";
    conversation.updatedAt = Date.now();
    await this.save();
  }

  async save() {
    await fs.writeFile(this.filePath, `${JSON.stringify(this.state, null, 2)}\n`);
  }

  getRoute(routeKey) {
    this.state.routes[routeKey] = this.state.routes[routeKey] || createRoute(this.state.sessions[routeKey]);
    return this.state.routes[routeKey];
  }

  findConversation(route, selector) {
    const exact = route.conversations[String(selector)];
    if (exact) {
      return exact;
    }
    const index = Number.parseInt(String(selector), 10);
    return Number.isFinite(index) ? this.listRouteConversations(route)[index - 1] : null;
  }

  listRouteConversations(route) {
    return Object.values(route.conversations).sort((left, right) => right.updatedAt - left.updatedAt);
  }
}

function normalizeState(value) {
  return {
    routes: value?.routes || {},
    sessions: value?.sessions || {},
  };
}

function createRoute(legacySession) {
  const conversation = createConversation(DEFAULT_CONVERSATION_ID, {
    messages: Array.isArray(legacySession?.messages) ? legacySession.messages : [],
    updatedAt: Number(legacySession?.version || Date.now()),
  });
  return {
    activeConversationId: DEFAULT_CONVERSATION_ID,
    nextConversationId: 2,
    conversations: { [DEFAULT_CONVERSATION_ID]: conversation },
  };
}

function createConversation(id, options = {}) {
  const messages = Array.isArray(options.messages) ? options.messages : [];
  const now = Date.now();
  return {
    id,
    title: options.title || titleFromMessages(messages),
    messages,
    codexSessionId: String(options.codexSessionId || ""),
    createdAt: Number(options.createdAt || now),
    updatedAt: Number(options.updatedAt || now),
  };
}

function titleFromMessages(messages) {
  const firstUser = messages.find((item) => item?.role === "user" && item?.content);
  const content = String(firstUser?.content || "新对话").replace(/\s+/g, " ").trim();
  return content.length > TITLE_LENGTH ? `${content.slice(0, TITLE_LENGTH)}...` : content;
}
