import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const MAX_DIR_ITEMS = 200;
const MAX_FILE_BYTES = 200000;
const MAX_SNAPSHOT_FILES = 800;
const GIT_MAX_BUFFER_BYTES = 10 * 1024 * 1024;
const DENIED_SEGMENTS = new Set([
  ".git",
  "node_modules",
  "__pycache__",
  ".venv",
  "venv",
  "logs",
  "data",
  "dist",
  "build",
  "coverage",
]);
const DENIED_FILE_PATTERN = /(^\.env$|\.pem$|\.key$|\.sqlite$|\.db$|\.db-wal$|\.db-shm$)/iu;
const execFileAsync = promisify(execFile);

export async function createWorkspaceSnapshot(config) {
  const entries = await Promise.all(config.workspaceRoots.map((root) => snapshotRoot(root)));
  return new Map(entries.flat());
}

export async function handleWorkspaceApi(options) {
  const { request, url } = options;
  if (!url.pathname.startsWith("/api/workspace")) {
    return { handled: false };
  }
  if (request.method === "GET" && url.pathname === "/api/workspace/roots") {
    return ok({ roots: options.config.workspaceRoots });
  }
  if (request.method === "GET" && url.pathname === "/api/workspace/tree") {
    return ok({ items: await listTree(options) });
  }
  if (request.method === "GET" && url.pathname === "/api/workspace/file") {
    return ok(await readWorkspaceFile(options));
  }
  if (request.method === "GET" && url.pathname === "/api/workspace/diff") {
    return ok(await readWorkspaceDiff(options));
  }
  return { handled: true, status: 404, payload: { error: "not found" } };
}

async function listTree({ url, config }) {
  const dirPath = resolveWorkspacePath({ config, unsafePath: url.searchParams.get("path") });
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  return entries
    .filter((entry) => isVisibleEntry(entry.name))
    .sort(compareEntries)
    .slice(0, MAX_DIR_ITEMS)
    .map((entry) => entryNode({ dirPath, entry }));
}

async function readWorkspaceFile({ url, config }) {
  const filePath = resolveWorkspacePath({ config, unsafePath: url.searchParams.get("path") });
  const stat = await fs.stat(filePath);
  if (!stat.isFile()) {
    throw new Error(`not a file: ${filePath}`);
  }
  if (stat.size > MAX_FILE_BYTES) {
    throw new Error(`file too large: ${filePath}`);
  }
  return { path: filePath, content: await fs.readFile(filePath, "utf8") };
}

async function readWorkspaceDiff({ config }) {
  const results = await Promise.all(config.workspaceRoots.map(readGitRootDiff));
  return {
    files: results.flatMap((result) => result.files),
    errors: results.flatMap((result) => result.errors),
  };
}

async function snapshotRoot(root) {
  const files = await walkWorkspace(root, []);
  const limited = files.slice(0, MAX_SNAPSHOT_FILES);
  const pairs = await Promise.all(limited.map(snapshotFile));
  return pairs.filter(Boolean);
}

async function walkWorkspace(dir, acc) {
  if (acc.length >= MAX_SNAPSHOT_FILES) {
    return acc;
  }
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries.filter((item) => isVisibleEntry(item.name)).sort(compareEntries)) {
    await walkEntry({ dir, entry, acc });
  }
  return acc;
}

async function walkEntry({ dir, entry, acc }) {
  const fullPath = path.join(dir, entry.name);
  if (entry.isDirectory()) {
    await walkWorkspace(fullPath, acc);
    return;
  }
  if (entry.isFile() && acc.length < MAX_SNAPSHOT_FILES) {
    acc.push(fullPath);
  }
}

async function snapshotFile(filePath) {
  const stat = await fs.stat(filePath);
  if (!stat.isFile() || stat.size > MAX_FILE_BYTES) {
    return null;
  }
  return [filePath, await fs.readFile(filePath, "utf8")];
}

function resolveWorkspacePath({ config, unsafePath }) {
  const rawPath = String(unsafePath || config.workspaceRoots[0] || "").trim();
  const resolved = path.resolve(rawPath);
  const root = config.workspaceRoots.find((item) => isInsideRoot({ root: item, resolved }));
  if (!root) {
    throw new Error(`path outside WORKSPACE_ROOTS: ${resolved}`);
  }
  assertAllowedPath({ root, resolved });
  return resolved;
}

function assertAllowedPath({ root, resolved }) {
  const relative = path.relative(root, resolved);
  const segments = relative.split(path.sep).filter(Boolean);
  if (segments.some((segment) => DENIED_SEGMENTS.has(segment))) {
    throw new Error(`path is denied: ${resolved}`);
  }
  if (DENIED_FILE_PATTERN.test(path.basename(resolved))) {
    throw new Error(`file is denied: ${resolved}`);
  }
}

function isInsideRoot({ root, resolved }) {
  return resolved === root || resolved.startsWith(`${root}${path.sep}`);
}

function isVisibleEntry(name) {
  return !DENIED_SEGMENTS.has(name) && !DENIED_FILE_PATTERN.test(name);
}

function compareEntries(left, right) {
  if (left.isDirectory() !== right.isDirectory()) {
    return left.isDirectory() ? -1 : 1;
  }
  return left.name.localeCompare(right.name);
}

function entryNode({ dirPath, entry }) {
  return {
    name: entry.name,
    path: path.join(dirPath, entry.name),
    type: entry.isDirectory() ? "dir" : "file",
  };
}

function diffFile({ filePath, before = "", after = "" }) {
  const changed = before !== after;
  return {
    path: filePath,
    changed,
    lines: changed ? diffLines({ before, after }) : [],
  };
}

async function readGitRootDiff(root) {
  try {
    const gitRoot = await findGitRoot(root);
    const changed = await readChangedPaths({ root, gitRoot });
    const files = await Promise.all(changed.map((item) => readGitFileDiff({ item, gitRoot })));
    return { files: files.filter(Boolean), errors: [] };
  } catch (error) {
    return { files: [], errors: [formatGitError({ root, error })] };
  }
}

function formatGitError({ root, error }) {
  const message = String(error.stderr || error.message || error).trim();
  if (message.includes("not a git repository")) {
    return `${root}: 不是 Git 仓库，无法生成当前修改。`;
  }
  return `${root}: ${message}`;
}

async function findGitRoot(root) {
  const { stdout } = await execGit({ cwd: root, args: ["rev-parse", "--show-toplevel"] });
  return path.resolve(stdout.trim());
}

async function readChangedPaths({ root, gitRoot }) {
  const relRoot = path.relative(gitRoot, root) || ".";
  const { stdout } = await execGit({
    cwd: gitRoot,
    args: ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", relRoot],
  });
  return parseStatus(stdout).filter((item) => isReviewableStatus(item.status));
}

function parseStatus(stdout) {
  return String(stdout || "")
    .split("\0")
    .filter(Boolean)
    .map((entry) => ({ status: entry.slice(0, 2), relPath: entry.slice(3) }));
}

function isReviewableStatus(status) {
  return status.trim() && status !== "!!";
}

async function readGitFileDiff({ item, gitRoot }) {
  const filePath = path.join(gitRoot, item.relPath);
  if (item.status === "??") {
    return readUntrackedFileDiff({ filePath });
  }
  const { stdout } = await execGit({
    cwd: gitRoot,
    args: ["diff", "--no-color", "--no-ext-diff", "--", item.relPath],
  });
  return parseUnifiedDiff({ stdout, fallbackPath: filePath, gitRoot });
}

async function readUntrackedFileDiff({ filePath }) {
  const stat = await fs.stat(filePath);
  if (!stat.isFile() || stat.size > MAX_FILE_BYTES) {
    return null;
  }
  const content = await fs.readFile(filePath, "utf8");
  return {
    path: filePath,
    changed: true,
    lines: content.split(/\r?\n/u).map((text) => ({ type: "add", text })),
  };
}

function parseUnifiedDiff({ stdout, fallbackPath, gitRoot }) {
  const lines = String(stdout || "").split(/\r?\n/u);
  const filePath = parseDiffPath({ lines, fallbackPath, gitRoot });
  const parsed = lines.flatMap(parseDiffLine);
  return parsed.length ? { path: filePath, changed: true, lines: parsed } : null;
}

function parseDiffPath({ lines, fallbackPath, gitRoot }) {
  const marker = lines.find((line) => line.startsWith("+++ b/"));
  return marker ? path.join(gitRoot, marker.slice(6)) : fallbackPath;
}

function parseDiffLine(line) {
  if (!line || line.startsWith("+++") || line.startsWith("---") || line.startsWith("@@")) {
    return [];
  }
  if (line.startsWith("+")) {
    return [{ type: "add", text: line.slice(1) }];
  }
  if (line.startsWith("-")) {
    return [{ type: "remove", text: line.slice(1) }];
  }
  if (line.startsWith(" ")) {
    return [{ type: "context", text: line.slice(1) }];
  }
  return [];
}

function execGit({ cwd, args }) {
  return execFileAsync("git", args, { cwd, maxBuffer: GIT_MAX_BUFFER_BYTES });
}

function diffLines({ before, after }) {
  const oldLines = before.split(/\r?\n/u);
  const newLines = after.split(/\r?\n/u);
  const rows = [];
  const count = Math.max(oldLines.length, newLines.length);
  for (let index = 0; index < count; index += 1) {
    appendDiffLine({ rows, oldText: oldLines[index], newText: newLines[index] });
  }
  return rows;
}

function appendDiffLine({ rows, oldText, newText }) {
  if (oldText === newText) {
    rows.push({ type: "context", text: oldText || "" });
    return;
  }
  if (oldText !== undefined) {
    rows.push({ type: "remove", text: oldText });
  }
  if (newText !== undefined) {
    rows.push({ type: "add", text: newText });
  }
}

function ok(payload) {
  return { handled: true, status: 200, payload };
}
