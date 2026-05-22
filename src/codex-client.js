import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { attachmentPromptLines, isImageAttachment } from "./attachments.js";

const STDIO_ENCODING = "utf8";
const TEMP_PREFIX = "codex-qq-";
const SESSION_ID_PATTERN = /session id:\s*([0-9a-f-]{36})/iu;
const THREAD_ID_PATTERN = /"thread_id"\s*:\s*"([0-9a-f-]{36})"/iu;

export class CodexClient {
  constructor(config) {
    this.config = config;
    this.activeProcesses = new Set();
  }

  async complete({ message, contextLabel, history, codexSessionId = "", attachments = [] }) {
    const prompt = this.buildPrompt(message, contextLabel, history, attachments);
    return withOutputFile(async (outputFile) => {
      const args = this.buildArgs(prompt, outputFile, codexSessionId, attachments);
      const result = await this.runCodex(args);
      return {
        reply: await readCodexReply(outputFile, result.stderr),
        codexSessionId: extractSessionId(result.stdout) || codexSessionId,
      };
    });
  }

  async completeStream({ message, contextLabel, history, codexSessionId = "", attachments = [], onEvent }) {
    const prompt = this.buildPrompt(message, contextLabel, history, attachments);
    return withOutputFile(async (outputFile) => {
      const args = addJsonFlag(this.buildArgs(prompt, outputFile, codexSessionId, attachments));
      const result = await runJsonProcess({
        command: this.config.codexCommand,
        args,
        cwd: this.config.codexWorkdir,
        timeoutMs: this.config.codexTimeoutMs,
        onChild: (child) => this.trackProcess(child),
        onEvent,
      });
      return {
        reply: await readCodexReply(outputFile, result.stderr),
        codexSessionId: extractSessionId(result.stdout) || codexSessionId,
      };
    });
  }

  buildPrompt(message, contextLabel, history, attachments = []) {
    const parts = [];
    if (this.config.systemPrompt) {
      parts.push(`系统要求:\n${this.config.systemPrompt}`);
    }
    if (contextLabel) {
      parts.push(`QQ 上下文:\n${contextLabel}`);
    }
    if (history.length) {
      parts.push(`最近对话:\n${formatHistory(history)}`);
    }
    if (attachments.length) {
      parts.push(`用户上传附件:\n${attachmentPromptLines(attachments).join("\n")}`);
    }
    parts.push(`用户本轮消息:\n${message}`);
    return parts.join("\n\n");
  }

  buildArgs(prompt, outputFile = "", sessionId = "", attachments = []) {
    if (sessionId) {
      return this.buildResumeArgs(prompt, outputFile, sessionId, attachments);
    }
    const args = [...this.config.codexArgs];
    if (this.config.codexModel) {
      args.push("--model", this.config.codexModel);
    }
    appendImageArgs({ args, attachments });
    if (outputFile) { args.push("--output-last-message", outputFile); }
    args.push(prompt);
    return args;
  }

  buildResumeArgs(prompt, outputFile, sessionId, attachments = []) {
    const args = ["exec", "resume", "--skip-git-repo-check"];
    if (this.config.codexModel) {
      args.push("--model", this.config.codexModel);
    }
    appendImageArgs({ args, attachments });
    if (outputFile) { args.push("--output-last-message", outputFile); }
    args.push(sessionId, prompt);
    return args;
  }

  runCodex(args) {
    return runProcess({
      command: this.config.codexCommand,
      args,
      cwd: this.config.codexWorkdir,
      timeoutMs: this.config.codexTimeoutMs,
      onChild: (child) => this.trackProcess(child),
    });
  }

  stopActive() {
    const active = Array.from(this.activeProcesses).filter((child) => child.exitCode === null);
    active.forEach((child) => child.kill("SIGTERM"));
    return active.length;
  }

  activeCount() {
    return Array.from(this.activeProcesses).filter((child) => child.exitCode === null).length;
  }

  trackProcess(child) {
    this.activeProcesses.add(child);
    child.once("close", () => this.activeProcesses.delete(child));
    child.once("error", () => this.activeProcesses.delete(child));
  }
}

function appendImageArgs({ args, attachments }) {
  attachments.filter(isImageAttachment).forEach((item) => args.push("--image", item.path));
}

function formatHistory(history) {
  return history.map((item) => `${item.role}: ${item.content}`).join("\n");
}

async function withOutputFile(task) {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), TEMP_PREFIX));
  const outputFile = path.join(tempDir, "last-message.txt");
  try {
    return await task(outputFile);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

async function readCodexReply(outputFile, stderr) {
  try {
    const text = await fs.readFile(outputFile, "utf8");
    return extractCodexReply(text, stderr);
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error(`Codex did not write output file: ${outputFile}`);
    }
    throw error;
  }
}

function runProcess({ command, args, cwd, timeoutMs, onChild }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: process.env,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
    });
    onChild?.(child);
    const buffers = createBuffers();
    const timer = createTimer(child, timeoutMs);
    child.stdout.setEncoding(STDIO_ENCODING);
    child.stderr.setEncoding(STDIO_ENCODING);
    child.stdout.on("data", (chunk) => buffers.stdout.push(chunk));
    child.stderr.on("data", (chunk) => buffers.stderr.push(chunk));
    child.on("error", (error) => reject(error));
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolveProcess({ code, signal, buffers, reject, resolve });
    });
  });
}

function runJsonProcess({ command, args, cwd, timeoutMs, onChild, onEvent }) {
  return new Promise((resolve, reject) => {
    const child = spawnProcess({ command, args, cwd });
    onChild?.(child);
    const buffers = createBuffers();
    const parser = createJsonLineParser(onEvent);
    const timer = createTimer(child, timeoutMs);
    child.stdout.on("data", (chunk) => {
      buffers.stdout.push(chunk);
      parser.push(chunk);
    });
    child.stderr.on("data", (chunk) => buffers.stderr.push(chunk));
    child.on("error", (error) => reject(error));
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      parser.flush();
      resolveProcess({ code, signal, buffers, reject, resolve });
    });
  });
}

function spawnProcess({ command, args, cwd }) {
  const child = spawn(command, args, {
    cwd,
    env: process.env,
    shell: false,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.setEncoding(STDIO_ENCODING);
  child.stderr.setEncoding(STDIO_ENCODING);
  return child;
}

function createBuffers() {
  return { stdout: [], stderr: [] };
}

function createJsonLineParser(onEvent) {
  let pending = "";
  return {
    push(chunk) {
      pending += chunk;
      const lines = pending.split(/\r?\n/u);
      pending = lines.pop() || "";
      lines.forEach((line) => emitJsonLine({ line, onEvent }));
    },
    flush() {
      emitJsonLine({ line: pending, onEvent });
      pending = "";
    },
  };
}

function emitJsonLine({ line, onEvent }) {
  const text = String(line || "").trim();
  if (!text || !text.startsWith("{")) {
    return;
  }
  onEvent(JSON.parse(text));
}

function createTimer(child, timeoutMs) {
  if (!timeoutMs) {
    return null;
  }
  return setTimeout(() => child.kill("SIGTERM"), timeoutMs);
}

function resolveProcess({ code, signal, buffers, reject, resolve }) {
  const stdout = buffers.stdout.join("").trim();
  const stderr = buffers.stderr.join("").trim();
  if (code !== 0) {
    reject(new Error(formatProcessError(code, signal, stderr)));
    return;
  }
  resolve({ stdout, stderr });
}

function formatProcessError(code, signal, stderr) {
  const status = signal ? `signal ${signal}` : `exit code ${code}`;
  return stderr ? `Codex failed with ${status}: ${stderr}` : `Codex failed with ${status}`;
}

export function extractCodexReply(stdout, stderr) {
  const text = String(stdout || "").trim();
  if (text) {
    return text;
  }
  const errorText = String(stderr || "").trim();
  if (errorText) {
    throw new Error(`Codex returned no stdout. stderr: ${errorText}`);
  }
  throw new Error("Codex returned empty output");
}

export function extractSessionId(stdout) {
  const text = String(stdout || "");
  return text.match(SESSION_ID_PATTERN)?.[1] || text.match(THREAD_ID_PATTERN)?.[1] || "";
}

function addJsonFlag(args) {
  const next = [...args];
  next.splice(Math.max(0, next.length - 1), 0, "--json");
  return next;
}
