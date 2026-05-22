import fs from "node:fs/promises";
import path from "node:path";

const LOG_LINES = 80;
const LOG_FILE = "codex_qq.log";

export async function handlePanelStatusApi(options) {
  const { request, url } = options;
  if (request.method === "GET" && url.pathname === "/api/status") {
    return ok(await statusPayload(options));
  }
  if (request.method === "POST" && url.pathname === "/api/chat/stop") {
    return ok({ stopped: options.codexClient.stopActive() });
  }
  return { handled: false };
}

async function statusPayload({ config, codexClient }) {
  return {
    status: "ok",
    activeTasks: codexClient.activeCount(),
    codexWorkdir: config.codexWorkdir,
    workspaceRoots: config.workspaceRoots,
    ports: {
      health: config.port,
      panel: config.panelPort,
      onebot: portFromUrl(config.onebotWsUrl),
    },
    log: await readRecentLog(config),
  };
}

async function readRecentLog(config) {
  const filePath = path.resolve(process.cwd(), "logs", LOG_FILE);
  try {
    const text = await fs.readFile(filePath, "utf8");
    return text.trim().split(/\r?\n/u).slice(-LOG_LINES);
  } catch (error) {
    if (error.code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

function portFromUrl(value) {
  try {
    return Number(new URL(value).port || 0);
  } catch {
    return 0;
  }
}

function ok(payload) {
  return { handled: true, status: 200, payload };
}
