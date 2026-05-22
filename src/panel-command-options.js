import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { parseCommandLine } from "./config.js";

const execFileAsync = promisify(execFile);
const STRINGS_MAX_BUFFER = 32 * 1024 * 1024;
const CODEX_ARGS_KEY = "CODEX_ARGS";
const FEATURE_LINE_PATTERN = /^(\S+)\s{2,}(.+?)\s+(true|false)$/u;
const SANDBOX_OPTIONS = ["read-only", "workspace-write", "danger-full-access"];
const APPROVAL_OPTIONS = ["untrusted", "on-request", "on-failure", "never"];

export async function handlePanelCommandOptionsApi(options) {
  const { request, url } = options;
  if (request.method === "GET" && url.pathname === "/api/commands/options") {
    return ok(await readCommandOptions({ ...options, command: url.searchParams.get("command") }));
  }
  if (request.method === "POST" && url.pathname === "/api/commands/options") {
    const payload = await options.readJsonBody(request);
    return ok(await updateCommandOptions({ ...options, payload }));
  }
  return { handled: false };
}

export async function readCommandOptions({ command, config }) {
  if (command === "/experiments") {
    return readFeatureOptions(config);
  }
  if (command === "/permissions") {
    return readPermissionOptions(config);
  }
  throw new Error(`command has no option panel: ${command}`);
}

async function updateCommandOptions({ payload, config }) {
  if (payload.command === "/experiments") {
    return updateFeatureOption({ payload, config });
  }
  if (payload.command === "/permissions") {
    return updatePermissionOption({ payload, config });
  }
  throw new Error(`command has no option panel: ${payload.command}`);
}

async function readFeatureOptions(config) {
  const lines = await codexStdout(config, ["features", "list"]);
  return {
    command: "/experiments",
    title: "/experiments",
    kind: "toggles",
    options: parseFeatureLines(lines),
  };
}

async function updateFeatureOption({ payload, config }) {
  const key = String(payload.key || "").trim();
  const options = parseFeatureLines(await codexStdout(config, ["features", "list"]));
  const option = options.find((item) => item.key === key);
  if (!option) {
    throw new Error(`unknown experimental feature: ${key}`);
  }
  const action = payload.value ? "enable" : "disable";
  await codexStdout(config, ["features", action, key]);
  return readFeatureOptions(config);
}

function readPermissionOptions(config) {
  const args = config.codexArgs || [];
  return {
    command: "/permissions",
    title: "/permissions",
    kind: "groups",
    groups: [
      optionGroup("sandbox", "Sandbox", currentArg(args, "--sandbox", "default"), SANDBOX_OPTIONS),
      optionGroup("approval", "Approval", currentArg(args, "--ask-for-approval", "default"), APPROVAL_OPTIONS),
    ],
  };
}

async function updatePermissionOption({ payload, config }) {
  const group = String(payload.group || "");
  const value = String(payload.value || "");
  const flag = permissionFlag(group);
  const choices = permissionChoices(group);
  if (!choices.includes(value)) {
    throw new Error(`invalid ${group}: ${value}`);
  }
  const nextArgs = setCommandArg(config.codexArgs || [], flag, value);
  await writeEnvValue(path.resolve(process.cwd(), ".env"), CODEX_ARGS_KEY, shellArgs(nextArgs));
  config.codexArgs = parseCommandLine(shellArgs(nextArgs));
  return readPermissionOptions(config);
}

export function parseFeatureLines(text) {
  return String(text || "")
    .split(/\r?\n/u)
    .map(parseFeatureLine)
    .filter(Boolean);
}

function parseFeatureLine(line) {
  const match = String(line || "").match(FEATURE_LINE_PATTERN);
  if (!match) {
    return null;
  }
  return { key: match[1], stage: match[2].trim(), enabled: match[3] === "true" };
}

async function codexStdout(config, args) {
  const { stdout, stderr } = await execFileAsync(config.codexCommand, args, {
    cwd: config.codexWorkdir,
    maxBuffer: STRINGS_MAX_BUFFER,
  });
  return String(stdout || stderr || "");
}

function optionGroup(key, title, current, choices) {
  return {
    key,
    title,
    current,
    options: choices.map((value) => ({ value, label: value, active: value === current })),
  };
}

function currentArg(args, flag, fallback) {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] || fallback : fallback;
}

function setCommandArg(args, flag, value) {
  const without = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === flag) {
      index += 1;
      continue;
    }
    without.push(args[index]);
  }
  return [...without, flag, value];
}

function permissionFlag(group) {
  if (group === "sandbox") {
    return "--sandbox";
  }
  if (group === "approval") {
    return "--ask-for-approval";
  }
  throw new Error(`invalid permission group: ${group}`);
}

function permissionChoices(group) {
  if (group === "sandbox") {
    return SANDBOX_OPTIONS;
  }
  if (group === "approval") {
    return APPROVAL_OPTIONS;
  }
  throw new Error(`invalid permission group: ${group}`);
}

async function writeEnvValue(filePath, key, value) {
  const raw = await fs.readFile(filePath, "utf8");
  const line = `${key}=${value}`;
  const pattern = new RegExp(`^${escapeRegExp(key)}=.*$`, "mu");
  const next = pattern.test(raw) ? raw.replace(pattern, line) : `${raw.trimEnd()}\n${line}\n`;
  await fs.writeFile(filePath, next);
}

function shellArgs(args) {
  return args.map(shellQuote).join(" ");
}

function shellQuote(value) {
  const text = String(value);
  return /^[\w./:=+-]+$/u.test(text) ? text : `'${text.replace(/'/gu, "'\\''")}'`;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function ok(payload) {
  return { handled: true, status: 200, payload };
}
