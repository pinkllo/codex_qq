import { spawn } from "node:child_process";

const URL_PATTERN = /https:\/\/[-a-z0-9]+\.trycloudflare\.com/iu;
const TUNNEL_TIMEOUT_MS = 30000;

export function startCloudflareTunnel({ localUrl, log }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const process = spawn("cloudflared", ["tunnel", "--url", localUrl, "--no-autoupdate"], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    const timer = setTimeout(() => fail(new Error("cloudflared did not report a URL")), TUNNEL_TIMEOUT_MS);
    const settle = (url) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve({ url, process });
    };
    const fail = (error) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      reject(error);
    };
    process.stdout.on("data", (chunk) => handleOutput({ chunk, settle, log }));
    process.stderr.on("data", (chunk) => handleOutput({ chunk, settle, log }));
    process.on("error", fail);
    process.on("exit", (code) => {
      fail(new Error(`cloudflared exited with code ${code}`));
    });
  });
}

function handleOutput({ chunk, settle, log }) {
  const text = chunk.toString("utf8");
  log(text.trim());
  const url = text.match(URL_PATTERN)?.[0];
  if (url) {
    settle(url);
  }
}
