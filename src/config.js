import fs from "node:fs";
import path from "node:path";

const DEFAULT_PORT = 8313;
const DEFAULT_MAX_MESSAGE_LENGTH = 1200;
const DEFAULT_RATE_LIMIT_MS = 800;
const DEFAULT_HISTORY_MESSAGES = 20;
const DEFAULT_ONEBOT_WS_URL = "ws://127.0.0.1:3001";
const DEFAULT_PANEL_PORT = 8314;
const DEFAULT_SYSTEM_PROMPT = "你正通过 QQ 与用户对话。默认用中文，回复要简洁、可执行，除非用户要求不要修改文件，否则可以在当前机器上完成代码任务。";
const DEFAULT_UPLOAD_MAX_BYTES = 20 * 1024 * 1024;
const MIN_MESSAGE_LENGTH = 200;
const MIN_HISTORY_MESSAGES = 2;

function loadDotEnv(dotEnvPath) {
  if (!fs.existsSync(dotEnvPath)) {
    return;
  }
  const raw = fs.readFileSync(dotEnvPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    setEnvLine(line);
  }
}

function setEnvLine(line) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#")) {
    return;
  }
  const eqIndex = trimmed.indexOf("=");
  if (eqIndex === -1) {
    return;
  }
  const key = trimmed.slice(0, eqIndex).trim();
  const value = stripQuotes(trimmed.slice(eqIndex + 1).trim());
  if (process.env[key] === undefined) {
    process.env[key] = value;
  }
}

function stripQuotes(value) {
  const quoted = value.length >= 2;
  const single = value.startsWith("'") && value.endsWith("'");
  const double = value.startsWith("\"") && value.endsWith("\"");
  return quoted && (single || double) ? value.slice(1, -1) : value;
}

function getString(name, defaultValue = "") {
  const value = process.env[name];
  return value === undefined || value === null ? defaultValue : String(value).trim();
}

function getBoolean(name, defaultValue = false) {
  const value = getString(name).toLowerCase();
  if (!value) {
    return defaultValue;
  }
  if (["1", "true", "yes", "y", "on"].includes(value)) {
    return true;
  }
  if (["0", "false", "no", "n", "off"].includes(value)) {
    return false;
  }
  throw new Error(`Invalid boolean environment variable: ${name}=${value}`);
}

function getInteger(name, defaultValue) {
  const value = getString(name);
  if (!value) {
    return defaultValue;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid integer environment variable: ${name}=${value}`);
  }
  return parsed;
}

function parseList(value) {
  const items = String(value || "")
    .split(/[\s,]+/g)
    .map((item) => item.trim())
    .filter(Boolean);
  return Array.from(new Set(items));
}

export function parseCommandLine(value) {
  const args = [];
  let current = "";
  let quote = "";
  for (const char of String(value || "")) {
    if (quote) {
      if (char === quote) {
        quote = "";
        continue;
      }
      current += char;
      continue;
    }
    if (char === "'" || char === "\"") {
      quote = char;
      continue;
    }
    if (/\s/u.test(char)) {
      if (current) {
        args.push(current);
        current = "";
      }
      continue;
    }
    current += char;
  }
  if (quote) {
    throw new Error("Unclosed quote in CODEX_ARGS");
  }
  if (current) {
    args.push(current);
  }
  return args;
}

export function loadConfig() {
  loadDotEnv(path.resolve(process.cwd(), ".env"));
  const dataDir = path.resolve(getString("DATA_DIR", "./data"));
  const codexWorkdir = path.resolve(getString("CODEX_WORKDIR", process.cwd()));
  const uploadDir = path.resolve(getString("UPLOAD_DIR", path.join(dataDir, "uploads")));
  return {
    port: getInteger("PORT", DEFAULT_PORT),
    healthHost: getString("HEALTH_HOST", "0.0.0.0"),
    dataDir,
    onebotWsUrl: getString("ONEBOT_WS_URL", DEFAULT_ONEBOT_WS_URL),
    onebotAccessToken: getString("ONEBOT_ACCESS_TOKEN"),
    botQq: getString("BOT_QQ"),
    botName: getString("BOT_NAME", "Codex"),
    requireMention: getBoolean("REQUIRE_MENTION", true),
    keywordTriggers: parseList(getString("KEYWORD_TRIGGERS")),
    allowBareGroupCommands: getBoolean("ALLOW_BARE_GROUP_COMMANDS", false),
    mentionSenderInGroup: getBoolean("MENTION_SENDER_IN_GROUP", false),
    admins: new Set(parseList(getString("ADMINS"))),
    allowedGroups: new Set(parseList(getString("ALLOWED_GROUPS"))),
    allowedUsers: new Set(parseList(getString("ALLOWED_USERS"))),
    blockedUsers: new Set(parseList(getString("BLOCKED_USERS"))),
    adminOnlyChat: getBoolean("ADMIN_ONLY_CHAT", false),
    notifyNonAdminBlocked: getBoolean("NOTIFY_NON_ADMIN_BLOCKED", false),
    codexCommand: getString("CODEX_COMMAND", "codex"),
    codexArgs: parseCommandLine(getString("CODEX_ARGS", "exec --skip-git-repo-check --sandbox workspace-write")),
    codexWorkdir,
    codexTimeoutMs: Math.max(0, getInteger("CODEX_TIMEOUT_MS", 0)),
    codexModel: getString("CODEX_MODEL"),
    systemPrompt: getString("SYSTEM_PROMPT", DEFAULT_SYSTEM_PROMPT),
    maxMessageLength: Math.max(MIN_MESSAGE_LENGTH, getInteger("MAX_MESSAGE_LENGTH", DEFAULT_MAX_MESSAGE_LENGTH)),
    rateLimitMs: Math.max(0, getInteger("RATE_LIMIT_MS", DEFAULT_RATE_LIMIT_MS)),
    localHistoryMaxMessages: Math.max(MIN_HISTORY_MESSAGES, getInteger("LOCAL_HISTORY_MAX_MESSAGES", DEFAULT_HISTORY_MESSAGES)),
    panelHost: getString("PANEL_HOST", "127.0.0.1"),
    panelPort: getInteger("PANEL_PORT", DEFAULT_PANEL_PORT),
    panelToken: getString("PANEL_TOKEN"),
    uploadDir,
    uploadMaxBytes: Math.max(1, getInteger("UPLOAD_MAX_BYTES", DEFAULT_UPLOAD_MAX_BYTES)),
    workspaceRoots: parseWorkspaceRoots(codexWorkdir),
  };
}

function parseWorkspaceRoots(defaultRoot) {
  const roots = parseList(getString("WORKSPACE_ROOTS"));
  const resolved = roots.length ? roots : [defaultRoot];
  return resolved.map((root) => path.resolve(root));
}
