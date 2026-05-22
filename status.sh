#!/usr/bin/env bash
set -euo pipefail
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/env.sh
source "${APP_DIR}/scripts/env.sh"
ENV_FILE="${APP_DIR}/.env"
APP_PORT="$(env_file_value PORT "8313" "${ENV_FILE}")"
PANEL_PORT="$(env_file_value PANEL_PORT "8314" "${ENV_FILE}")"

show_port() {
  local port="$1"
  local name="$2"
  if ss -ltn | awk '{print $4}' | grep -Eq "[:.]${port}$"; then
    echo "[ok] ${name}: ${port}"
    return
  fi
  echo "[down] ${name}: ${port}"
}

"${APP_DIR}/scripts/napcat.sh" status
show_port "${APP_PORT}" "codex_qq"
show_port "${PANEL_PORT}" "codex_qq panel"

if pgrep -f "[c]loudflared tunnel --url http://127.0.0.1:${PANEL_PORT}" >/dev/null 2>&1; then
  echo "[ok] cloudflared tunnel"
else
  echo "[down] cloudflared tunnel"
fi

if command -v codex >/dev/null 2>&1; then
  echo "[ok] Codex: $(codex --version)"
else
  echo "[down] Codex: command not found"
fi

if command -v cloudflared >/dev/null 2>&1; then
  echo "[ok] cloudflared: $(cloudflared --version)"
else
  echo "[down] cloudflared: command not found"
fi
