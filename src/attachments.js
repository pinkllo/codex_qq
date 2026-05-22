import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

const IMAGE_TYPES = new Set(["image"]);
const SAFE_NAME_PATTERN = /[^a-zA-Z0-9._-]+/gu;

export class AttachmentStore {
  constructor({ uploadDir, maxBytes }) {
    this.uploadDir = uploadDir;
    this.maxBytes = maxBytes;
    this.items = new Map();
  }

  async saveBuffer({ buffer, source, name, mime = "" }) {
    if (buffer.length > this.maxBytes) {
      throw new Error(`attachment too large: ${name}`);
    }
    await fs.mkdir(this.uploadDir, { recursive: true });
    const item = buildItem({ source, name, mime, uploadDir: this.uploadDir });
    await fs.writeFile(item.path, buffer);
    this.items.set(item.id, item);
    return item;
  }

  resolve(ids) {
    return (ids || []).map((id) => {
      const item = this.items.get(String(id));
      if (!item) {
        throw new Error(`unknown attachment id: ${id}`);
      }
      return item;
    });
  }

  get(id) {
    return this.items.get(String(id)) || null;
  }
}

export async function saveOneBotAttachments({ message, onebot, store }) {
  const segments = attachmentSegments(message);
  const items = [];
  for (const segment of segments) {
    items.push(await saveOneBotSegment({ segment, onebot, store }));
  }
  return items;
}

export function attachmentPromptLines(attachments) {
  return (attachments || []).map((item) => `- ${item.kind}: ${item.name} (${item.path})`);
}

export function isImageAttachment(item) {
  return IMAGE_TYPES.has(item.kind);
}

async function saveOneBotSegment({ segment, onebot, store }) {
  const source = segment.type;
  const info = await resolveOneBotFile({ segment, onebot });
  const buffer = await readAttachmentBuffer(info);
  return store.saveBuffer({ buffer, source, name: info.name, mime: info.mime });
}

async function resolveOneBotFile({ segment, onebot }) {
  const data = segment.data || {};
  if (data.url) {
    return { url: String(data.url), name: data.file || `${segment.type}.bin`, mime: data.mime || "" };
  }
  const result = await requestOneBotFile({ segment, onebot });
  return normalizeOneBotResult({ result, segment });
}

async function requestOneBotFile({ segment, onebot }) {
  if (segment.type === "image") {
    return onebot.sendAction("get_image", { file: segment.data?.file });
  }
  if (segment.type === "file") {
    return onebot.sendAction("get_file", { file_id: segment.data?.file_id || segment.data?.file });
  }
  throw new Error(`unsupported attachment type: ${segment.type}`);
}

function normalizeOneBotResult({ result, segment }) {
  const name = result?.file_name || result?.file || segment.data?.file || `${segment.type}.bin`;
  const mime = result?.mime || segment.data?.mime || "";
  if (result?.url) {
    return { url: String(result.url), name, mime };
  }
  if (result?.file) {
    return { path: String(result.file), name, mime };
  }
  throw new Error(`OneBot did not return a downloadable ${segment.type}`);
}

async function readAttachmentBuffer(info) {
  if (info.url) {
    return downloadUrl(info.url);
  }
  return fs.readFile(info.path);
}

async function downloadUrl(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`download failed: ${response.status} ${url}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

function attachmentSegments(message) {
  if (!Array.isArray(message)) {
    return [];
  }
  return message.filter((segment) => ["image", "file"].includes(String(segment?.type || "")));
}

function buildItem({ source, name, mime, uploadDir }) {
  const kind = source === "image" || String(mime).startsWith("image/") ? "image" : "file";
  const id = crypto.randomUUID();
  const safeName = safeFileName(name || `${kind}.bin`);
  const filePath = path.join(uploadDir, `${id}-${safeName}`);
  return { id, kind, name: safeName, mime, path: filePath };
}

function publicItem(item) {
  return {
    id: item.id,
    kind: item.kind,
    name: item.name,
    mime: item.mime,
    url: `/api/uploads/${item.id}`,
  };
}

export function publicAttachment(item) {
  return publicItem(item);
}

function safeFileName(name) {
  return path.basename(String(name)).replace(SAFE_NAME_PATTERN, "_").slice(0, 120) || "attachment.bin";
}
