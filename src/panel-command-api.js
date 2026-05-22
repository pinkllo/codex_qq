import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const STRINGS_MAX_BUFFER = 32 * 1024 * 1024;
const USAGE_COMMAND_PATTERN = /Usage:\s*(\/[a-z][a-z0-9-]*)/gu;
const SUGGESTED_COMMAND_PATTERN = /(\/[a-z][a-z0-9-]*)\s+-\s+/gu;
const TELEMETRY_COMMAND_PATTERN = /slash_command[a-z0-9._-]*(\/[a-z][a-z0-9-]*)/gu;
const DENIED_DETECTED_NAMES = new Set([
  "/backdrop",
  "/capabilities",
  "/credentials",
  "/forkforking",
  "/home",
  "/messages",
]);
const KNOWN_SLASH_COMMANDS = [
  ["/model", "choose what model and reasoning effort to use"],
  ["/ide", "include current selection, open files, and other context from your IDE"],
  ["/permissions", "choose what Codex is allowed to do"],
  ["/keymap", "remap TUI shortcuts"],
  ["/setup", "set up elevated agent sandbox"],
  ["/sandbox-add-read-dir", "let sandbox read a directory"],
  ["/experiments", "toggle experimental features"],
  ["/approvals", "approve one retry of a recent auto-review denial"],
  ["/memory", "configure memory use and generation"],
  ["/skills", "use skills to improve how Codex performs specific tasks"],
  ["/hooks", "view and manage lifecycle hooks"],
  ["/review", "review current changes and find issues"],
  ["/rename", "rename the current thread"],
  ["/new", "start a new chat"],
  ["/resume", "resume a saved chat"],
  ["/fork", "fork the current chat"],
  ["/init", "create an AGENTS.md file"],
  ["/compact", "summarize conversation"],
  ["/plan", "switch to Plan mode"],
  ["/goal", "set or view the goal"],
  ["/side", "start a side conversation"],
  ["/copy", "copy last response as markdown"],
  ["/raw", "toggle raw scrollback mode"],
  ["/diff", "show git diff"],
  ["/status", "show current session configuration"],
  ["/debug-config", "show config layers and requirement sources"],
  ["/terminal-title", "configure terminal title items"],
  ["/status-line", "configure status line items"],
  ["/theme", "choose a syntax highlighting theme"],
  ["/mcp", "list configured MCP tools"],
  ["/apps", "manage apps"],
  ["/plugins", "browse plugins"],
  ["/quit", "exit Codex"],
  ["/feedback", "send logs to maintainers"],
  ["/rollout-path", "print the rollout file path"],
  ["/ps", "list background terminals"],
  ["/stop", "stop all background terminals"],
  ["/clear", "clear the terminal and start a new chat"],
  ["/personality", "choose a communication style"],
  ["/voice", "toggle realtime voice mode"],
  ["/audio", "configure realtime microphone/speaker"],
  ["/test-approval", "test approval requests"],
  ["/agent", "switch the active agent thread"],
];

const READY_COMMANDS = new Map([
  ["/model", { action: "client:model" }],
  ["/new", { action: "client:new" }],
  ["/resume", { action: "client:resume" }],
  ["/diff", { action: "client:diff" }],
  ["/review", { action: "client:review" }],
  ["/clear", { action: "client:clear" }],
  ["/status", { action: "server:status" }],
  ["/debug-config", { action: "server:debug-config" }],
  ["/ps", { action: "server:ps" }],
  ["/stop", { action: "server:stop" }],
  ["/permissions", { action: "server:permissions", presentation: "options" }],
  ["/experiments", { action: "server:experiments", presentation: "options" }],
  ["/mcp", { action: "server:mcp" }],
  ["/plugins", { action: "server:plugins" }],
  ["/skills", { action: "server:skills" }],
  ["/theme", { action: "server:theme" }],
]);

export async function handlePanelCommandApi(options) {
  const { request, url } = options;
  if (request.method === "GET" && url.pathname === "/api/commands") {
    return ok({ commands: await listPanelCommands(options.config) });
  }
  if (request.method === "POST" && url.pathname === "/api/commands/run") {
    return runPanelCommand({ ...options, payload: await options.readJsonBody(request) });
  }
  return { handled: false };
}

export async function listPanelCommands(config) {
  const detected = await detectSlashCommands(config);
  const merged = mergeCommands(detected);
  return merged.map(commandPayload);
}

async function runPanelCommand({ payload, config, codexClient }) {
  const name = normalizeCommand(payload.command);
  if (name === "/status") {
    return ok({ lines: statusLines({ config, codexClient }) });
  }
  if (name === "/debug-config") {
    return ok({ lines: debugConfigLines(config) });
  }
  if (name === "/ps") {
    return ok({ lines: [`/ps`, `activeTasks: ${codexClient.activeCount()}`] });
  }
  if (name === "/stop") {
    return ok({ lines: [`/stop`, `stopped: ${codexClient.stopActive()}`] });
  }
  if (name === "/permissions") {
    return ok({ lines: permissionsLines(config) });
  }
  if (name === "/experiments") {
    return ok({ lines: await codexLines({ config, command: name, args: ["features", "list"] }) });
  }
  if (name === "/mcp") {
    return ok({ lines: await codexLines({ config, command: name, args: ["mcp", "list"] }) });
  }
  if (name === "/plugins") {
    return ok({ lines: await codexLines({ config, command: name, args: ["plugin", "list"] }) });
  }
  if (name === "/skills") {
    return ok({ lines: await skillsLines() });
  }
  if (name === "/theme") {
    return ok({ lines: await themeLines() });
  }
  return { handled: true, status: 501, payload: { error: `command is detected but not implemented: ${name}` } };
}

async function detectSlashCommands(config) {
  const binary = await findCodexBinary(config.codexCommand);
  const raw = binary ? await readBinaryStrings(binary) : "";
  const names = extractDetectedNames(raw);
  return names.map((name) => ({
    name,
    description: knownDescription(name) || "Detected in the installed Codex CLI.",
    source: "codex",
  }));
}

function extractDetectedNames(raw) {
  return Array.from(new Set([
    ...matches(raw, USAGE_COMMAND_PATTERN),
    ...matches(raw, SUGGESTED_COMMAND_PATTERN),
    ...matches(raw, TELEMETRY_COMMAND_PATTERN),
  ])).filter((name) => !DENIED_DETECTED_NAMES.has(name));
}

function matches(raw, pattern) {
  return Array.from(String(raw || "").matchAll(pattern)).map((match) => match[1]);
}

async function findCodexBinary(command) {
  const { stdout } = await execFileAsync("which", [command]);
  const wrapperPath = await fs.realpath(stdout.trim());
  if (!wrapperPath.endsWith(path.join("bin", "codex.js"))) {
    return wrapperPath;
  }
  return findManagedBinary(path.resolve(wrapperPath, "..", ".."));
}

async function findManagedBinary(packageRoot) {
  const nodeModules = path.join(packageRoot, "node_modules");
  const packagePath = await findNativePackage(nodeModules);
  if (!packagePath) {
    throw new Error(`Codex native package not found under ${nodeModules}`);
  }
  const vendor = path.join(packagePath, "vendor");
  const triples = await fs.readdir(vendor);
  return path.join(vendor, triples[0], "codex", process.platform === "win32" ? "codex.exe" : "codex");
}

async function findNativePackage(nodeModules) {
  const openaiDir = path.join(nodeModules, "@openai");
  const entries = await fs.readdir(openaiDir, { withFileTypes: true });
  const match = entries.find((entry) => entry.isDirectory() && entry.name.startsWith("codex-"));
  return match ? path.join(openaiDir, match.name) : "";
}

async function readBinaryStrings(binary) {
  const { stdout } = await execFileAsync("strings", [binary], { maxBuffer: STRINGS_MAX_BUFFER });
  return stdout;
}

function mergeCommands(detected) {
  const commands = new Map(KNOWN_SLASH_COMMANDS.map(([name, description]) => [name, { name, description, source: "known" }]));
  detected.forEach((item) => commands.set(item.name, item));
  return Array.from(commands.values()).sort(compareCommands);
}

function commandPayload(command) {
  const ready = READY_COMMANDS.get(command.name);
  return {
    ...command,
    status: ready ? "ready" : "detected",
    action: ready?.action || "server:unsupported",
    presentation: ready?.presentation || "message",
  };
}

function compareCommands(left, right) {
  const leftReady = READY_COMMANDS.has(left.name) ? 0 : 1;
  const rightReady = READY_COMMANDS.has(right.name) ? 0 : 1;
  return leftReady - rightReady || left.name.localeCompare(right.name);
}

function statusLines({ config, codexClient }) {
  return ["/status", `activeTasks: ${codexClient.activeCount()}`, `codexWorkdir: ${config.codexWorkdir}`];
}

function debugConfigLines(config) {
  return ["/debug-config", `CODEX_COMMAND=${config.codexCommand}`, `CODEX_WORKDIR=${config.codexWorkdir}`];
}

function permissionsLines(config) {
  const args = config.codexArgs || [];
  return [
    "/permissions",
    `CODEX_ARGS=${args.join(" ")}`,
    `sandbox=${argValue(args, "--sandbox") || "default"}`,
    `approval=${argValue(args, "--ask-for-approval") || "default"}`,
    `workdir=${config.codexWorkdir}`,
  ];
}

async function codexLines({ config, command, args }) {
  const { stdout, stderr } = await execFileAsync(config.codexCommand, args, {
    cwd: config.codexWorkdir,
    maxBuffer: STRINGS_MAX_BUFFER,
  });
  const body = String(stdout || stderr || "").trim();
  return [command, ...(body ? body.split(/\r?\n/u) : ["无输出"])];
}

async function skillsLines() {
  const roots = [path.join(process.env.HOME || "", ".codex", "skills")];
  const skills = (await Promise.all(roots.map(listSkillRoot))).flat();
  return skills.length ? ["/skills", ...skills] : ["/skills", "没有发现已安装 skill。"];
}

async function listSkillRoot(root) {
  const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
}

async function themeLines() {
  const theme = await readCodexConfigValue("tui.theme");
  return ["/theme", `theme=${theme || "default"}`];
}

async function readCodexConfigValue(key) {
  const filePath = path.join(process.env.HOME || "", ".codex", "config.toml");
  const raw = await fs.readFile(filePath, "utf8").catch(() => "");
  const pattern = new RegExp(`^${escapeRegExp(key)}\\s*=\\s*"?([^"\\n]+)"?`, "mu");
  return raw.match(pattern)?.[1] || "";
}

function argValue(args, name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] || "" : "";
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function normalizeCommand(command) {
  const name = String(command || "").trim().split(/\s+/u)[0];
  if (!name.startsWith("/")) {
    throw new Error(`invalid command: ${command}`);
  }
  return name;
}

function knownDescription(name) {
  return KNOWN_SLASH_COMMANDS.find(([command]) => command === name)?.[1] || "";
}

function ok(payload) {
  return { handled: true, status: 200, payload };
}
