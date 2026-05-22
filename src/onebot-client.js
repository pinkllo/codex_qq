import { EventEmitter } from "node:events";
import WebSocket from "ws";

const REQUEST_TIMEOUT_MS = 10000;
const SEND_TIMEOUT_MS = 15000;
const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 30000;

export class OneBotClient extends EventEmitter {
  constructor({ wsUrl, accessToken }) {
    super();
    this.wsUrl = wsUrl;
    this.accessToken = accessToken;
    this.ws = null;
    this.selfId = "";
    this.pending = new Map();
    this.reconnectTimer = null;
    this.reconnectAttempts = 0;
    this.closedManually = false;
  }

  connect() {
    this.closedManually = false;
    this.openSocket();
  }

  openSocket() {
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) {
      return;
    }
    this.ws = new WebSocket(this.wsUrl, { headers: this.buildHeaders() });
    this.ws.on("open", () => this.handleOpen());
    this.ws.on("message", (buffer) => this.handleMessage(buffer));
    this.ws.on("close", () => this.handleClose());
    this.ws.on("error", (error) => this.emit("warn", `OneBot socket error: ${String(error)}`));
  }

  buildHeaders() {
    return this.accessToken ? { Authorization: `Bearer ${this.accessToken}` } : {};
  }

  handleOpen() {
    this.reconnectAttempts = 0;
    this.emit("connect");
  }

  handleMessage(buffer) {
    try {
      const payload = JSON.parse(buffer.toString());
      this.captureSelfId(payload);
      if (this.resolvePending(payload)) {
        return;
      }
      this.emitPayload(payload);
    } catch (error) {
      this.emit("warn", `Failed to parse OneBot payload: ${String(error)}`);
    }
  }

  captureSelfId(payload) {
    if (payload?.self_id && !this.selfId) {
      this.selfId = String(payload.self_id);
    }
  }

  resolvePending(payload) {
    if (!payload?.echo || !this.pending.has(payload.echo)) {
      return false;
    }
    const pending = this.pending.get(payload.echo);
    clearTimeout(pending.timer);
    this.pending.delete(payload.echo);
    if (payload.status === "ok") {
      pending.resolve(payload.data);
      return true;
    }
    pending.reject(new Error(payload.msg || "OneBot request failed"));
    return true;
  }

  emitPayload(payload) {
    if (payload?.post_type === "message") {
      this.emit("message", payload);
      return;
    }
    if (payload?.post_type === "meta_event") {
      this.emit("meta_event", payload);
    }
  }

  handleClose() {
    this.ws = null;
    this.emit("disconnect");
    this.rejectPending("OneBot socket closed");
    this.scheduleReconnect();
  }

  scheduleReconnect() {
    if (this.closedManually || this.reconnectTimer) {
      return;
    }
    const delay = Math.min(RECONNECT_BASE_MS * 2 ** this.reconnectAttempts, RECONNECT_MAX_MS);
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => this.reconnect(), delay);
  }

  reconnect() {
    this.reconnectTimer = null;
    this.openSocket();
  }

  rejectPending(message) {
    for (const [echo, pending] of this.pending.entries()) {
      clearTimeout(pending.timer);
      pending.reject(new Error(message));
      this.pending.delete(echo);
    }
  }

  sendAction(action, params = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error("OneBot WebSocket is not connected");
    }
    const echo = Math.random().toString(36).slice(2);
    return this.sendPayload(action, params, echo, timeoutMs);
  }

  sendPayload(action, params, echo, timeoutMs) {
    const payload = JSON.stringify({ action, params, echo });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.timeoutPending(echo, reject, action), timeoutMs);
      this.pending.set(echo, { resolve, reject, timer });
      this.ws.send(payload, (error) => this.handleSendResult(error, echo, timer, reject));
    });
  }

  timeoutPending(echo, reject, action) {
    this.pending.delete(echo);
    reject(new Error(`OneBot action timed out: ${action}`));
  }

  handleSendResult(error, echo, timer, reject) {
    if (!error) {
      return;
    }
    clearTimeout(timer);
    this.pending.delete(echo);
    reject(error);
  }

  async getLoginInfo() {
    const data = await this.sendAction("get_login_info");
    if (data?.user_id) {
      this.selfId = String(data.user_id);
    }
    return data;
  }

  getMsg(messageId) {
    return this.sendAction("get_msg", { message_id: messageId });
  }

  sendPrivateMsg(userId, message) {
    return this.sendAction("send_private_msg", { user_id: Number(userId), message }, SEND_TIMEOUT_MS);
  }

  sendGroupMsg(groupId, message) {
    return this.sendAction("send_group_msg", { group_id: Number(groupId), message }, SEND_TIMEOUT_MS);
  }

  close() {
    this.closedManually = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.rejectPending("OneBot client closed");
    this.ws?.close();
    this.ws = null;
  }
}
