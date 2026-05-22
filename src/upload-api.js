import fs from "node:fs/promises";
import { publicAttachment } from "./attachments.js";

const FORM_DATA_PATTERN = /^multipart\/form-data;\s*boundary=(.+)$/iu;

export async function handleUploadApi({ request, url, store }) {
  const uploadMatch = url.pathname.match(/^\/api\/uploads\/([^/]+)$/u);
  if (request.method === "GET" && uploadMatch) {
    return readUploadedFile({ store, id: uploadMatch[1] });
  }
  if (request.method === "POST" && url.pathname === "/api/uploads") {
    return saveUploadedFiles({ request, store });
  }
  return { handled: false };
}

async function saveUploadedFiles({ request, store }) {
  const boundary = contentBoundary(request.headers["content-type"]);
  const buffer = await readBodyBuffer(request);
  const files = parseMultipartFiles({ buffer, boundary });
  const attachments = [];
  for (const file of files) {
    attachments.push(publicAttachment(await store.saveBuffer(file)));
  }
  return { handled: true, status: 200, payload: { attachments } };
}

async function readUploadedFile({ store, id }) {
  const item = store.get(id);
  if (!item) {
    return { handled: true, status: 404, payload: { error: "not found" } };
  }
  return {
    handled: true,
    raw: true,
    status: 200,
    headers: { "Content-Type": item.mime || "application/octet-stream" },
    body: await fs.readFile(item.path),
  };
}

function contentBoundary(contentType) {
  const match = String(contentType || "").match(FORM_DATA_PATTERN);
  if (!match) {
    throw new Error("multipart/form-data is required");
  }
  return match[1].replace(/^"|"$/gu, "");
}

function readBodyBuffer(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("error", reject);
    request.on("end", () => resolve(Buffer.concat(chunks)));
  });
}

function parseMultipartFiles({ buffer, boundary }) {
  const boundaryText = `--${boundary}`;
  const parts = buffer.toString("binary").split(boundaryText).slice(1, -1);
  return parts.map(parsePart).filter(Boolean);
}

function parsePart(part) {
  const trimmed = part.replace(/^\r\n/u, "").replace(/\r\n$/u, "");
  const index = trimmed.indexOf("\r\n\r\n");
  if (index === -1) {
    return null;
  }
  const headers = parseHeaders(trimmed.slice(0, index));
  const name = fileName(headers["content-disposition"]);
  if (!name) {
    return null;
  }
  return {
    buffer: Buffer.from(trimmed.slice(index + 4), "binary"),
    mime: headers["content-type"] || "",
    name,
    source: "web",
  };
}

function parseHeaders(raw) {
  return Object.fromEntries(raw.split(/\r\n/u).map((line) => {
    const index = line.indexOf(":");
    return [line.slice(0, index).toLowerCase(), line.slice(index + 1).trim()];
  }));
}

function fileName(disposition = "") {
  return disposition.match(/filename="([^"]+)"/u)?.[1] || "";
}
