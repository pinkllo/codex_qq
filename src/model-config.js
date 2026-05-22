import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const ENV_MODEL_KEY = "CODEX_MODEL";
const DEFAULT_MODEL = "gpt-5.5";

export const MODEL_OPTIONS = [
  "gpt-5.5",
  "gpt-5.4",
  "gpt-5.4-mini",
  "gpt-5.3-codex",
  "gpt-5.2",
];

export const REASONING_OPTIONS = ["low", "medium", "high", "xhigh"];

export async function readModelConfig(config) {
  return {
    model: config.codexModel || await readCodexConfigValue("model") || DEFAULT_MODEL,
    reasoningEffort: await readCodexConfigValue("model_reasoning_effort") || "medium",
    modelOptions: MODEL_OPTIONS,
    reasoningOptions: REASONING_OPTIONS,
  };
}

export async function updateModelConfig({ config, payload }) {
  const model = validateChoice(payload.model, MODEL_OPTIONS, "model");
  config.codexModel = model;
  await writeEnvValue(path.resolve(process.cwd(), ".env"), ENV_MODEL_KEY, model);
  return readModelConfig(config);
}

async function readCodexConfigValue(key) {
  const filePath = path.join(os.homedir(), ".codex", "config.toml");
  const raw = await fs.readFile(filePath, "utf8");
  const pattern = new RegExp(`^${escapeRegExp(key)}\\s*=\\s*"([^"]*)"`, "mu");
  return raw.match(pattern)?.[1] || "";
}

function validateChoice(value, choices, label) {
  const text = String(value || "").trim();
  if (!choices.includes(text)) {
    throw new Error(`invalid ${label}: ${text}`);
  }
  return text;
}

async function writeEnvValue(filePath, key, value) {
  const raw = await fs.readFile(filePath, "utf8");
  const line = `${key}=${value}`;
  const pattern = new RegExp(`^${escapeRegExp(key)}=.*$`, "mu");
  const next = pattern.test(raw) ? raw.replace(pattern, line) : `${raw.trimEnd()}\n${line}\n`;
  await fs.writeFile(filePath, next);
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}
