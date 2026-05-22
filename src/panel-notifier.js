import { startCloudflareTunnel } from "./cloudflare-tunnel.js";

export function createPanelExposureManager({ panel, log }) {
  let exposure = null;
  let pendingUrl = null;
  return {
    getUrl: async () => {
      if (isExposureActive(exposure)) {
        return exposure.publicUrl;
      }
      pendingUrl ||= startFreshExposure({ panel, log, setExposure: (next) => {
        exposure = next;
      } }).finally(() => {
        pendingUrl = null;
      });
      return pendingUrl;
    },
    close: () => closeExposure(exposure),
  };
}

export async function startPanelExposure({ panel, log }) {
  const tunnel = await startCloudflareTunnel({
    localUrl: panel.url,
    log: (line) => logTunnelLine({ line, log }),
  });
  const publicUrl = buildPublicUrl({ tunnelUrl: tunnel.url, token: panel.token });
  return {
    process: tunnel.process,
    publicUrl,
    closed: false,
    close: () => closeTunnel(tunnel.process),
  };
}

async function startFreshExposure({ panel, log, setExposure }) {
  const exposure = await startPanelExposure({ panel, log });
  setExposure(exposure);
  log(`panel public url: ${exposure.publicUrl}`);
  exposure.process.once("exit", (code, signal) => {
    if (!exposure.closed) {
      setExposure(null);
      log(`cloudflared tunnel exited: code=${code ?? "null"} signal=${signal ?? "null"}`);
    }
  });
  return exposure.publicUrl;
}

function isExposureActive(exposure) {
  return Boolean(exposure && !exposure.closed && exposure.process.exitCode === null && !exposure.process.killed);
}

function closeExposure(exposure) {
  if (!exposure || exposure.closed) {
    return;
  }
  exposure.closed = true;
  closeTunnel(exposure.process);
}

function closeTunnel(process) {
  if (process.exitCode === null && !process.killed) {
    process.kill("SIGTERM");
  }
}

function logTunnelLine({ line, log }) {
  const text = String(line || "").trim();
  if (text) {
    log(`[cloudflared] ${text}`);
  }
}

function buildPublicUrl({ tunnelUrl, token }) {
  const url = new URL(tunnelUrl);
  url.searchParams.set("token", token);
  return url.toString();
}
