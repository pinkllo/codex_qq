import { startCloudflareTunnel } from "./cloudflare-tunnel.js";

export async function startPanelExposure({ panel, log }) {
  const tunnel = await startCloudflareTunnel({
    localUrl: panel.url,
    log: (line) => logTunnelLine({ line, log }),
  });
  const publicUrl = buildPublicUrl({ tunnelUrl: tunnel.url, token: panel.token });
  return {
    publicUrl,
    close: () => tunnel.process.kill("SIGTERM"),
  };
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
