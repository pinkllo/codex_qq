#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_PORT="8313"
PANEL_PORT="8314"
LOG_DIR="${APP_DIR}/logs"
APP_LOG="${LOG_DIR}/codex_qq.log"
CLOUDFLARED_URL_AMD64="https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64"

cd "${APP_DIR}"
mkdir -p "${LOG_DIR}"
# shellcheck source=scripts/env.sh
source "${APP_DIR}/scripts/env.sh"
APP_PORT="$(env_file_value PORT "${APP_PORT}" "${APP_DIR}/.env")"
PANEL_PORT="$(env_file_value PANEL_PORT "${PANEL_PORT}" "${APP_DIR}/.env")"

is_port_listening() {
  ss -ltn | awk '{print $4}' | grep -Eq "[:.]${1}$"
}

kill_port_process() {
  local port="$1"
  local pids
  pids="$(ss -ltnp "sport = :${port}" | sed -n 's/.*pid=\([0-9]\+\).*/\1/p' | sort -u)"
  if [[ -n "${pids}" ]]; then
    kill ${pids}
  fi
}

ensure_cloudflared() {
  if command -v cloudflared >/dev/null 2>&1; then
    echo "[codex_qq] cloudflared 已安装: $(command -v cloudflared)"
    return
  fi
  if [[ "$(uname -m)" != "x86_64" ]]; then
    echo "[codex_qq] 只自动安装 x86_64 cloudflared，当前架构: $(uname -m)"
    exit 1
  fi
  echo "[codex_qq] 安装 cloudflared..."
  curl -L --fail -o /usr/local/bin/cloudflared "${CLOUDFLARED_URL_AMD64}"
  chmod +x /usr/local/bin/cloudflared
}

wait_for_port() {
  local port="$1"
  local name="$2"
  for _ in $(seq 1 30); do
    if is_port_listening "${port}"; then
      echo "[codex_qq] ${name} ${port} 已就绪。"
      return
    fi
    sleep 1
  done
  echo "[codex_qq] ${name} ${port} 未在 30 秒内就绪。"
  return 1
}

start_codex_qq() {
  if is_port_listening "${APP_PORT}"; then
    echo "[codex_qq] 发现旧 codex_qq 进程，先停止。"
    kill_port_process "${APP_PORT}"
    sleep 1
  fi
  if is_port_listening "${PANEL_PORT}"; then
    echo "[codex_qq] 发现旧 Web 面板进程，先停止。"
    kill_port_process "${PANEL_PORT}"
    sleep 1
  fi
  echo "[codex_qq] 启动 codex_qq..."
  setsid bash -lc "cd '${APP_DIR}' && exec ./start.sh >> '${APP_LOG}' 2>&1" >/dev/null 2>&1 < /dev/null &
  wait_for_port "${APP_PORT}" "codex_qq health"
  wait_for_port "${PANEL_PORT}" "codex_qq panel"
  echo "[codex_qq] 日志: ${APP_LOG}"
}

stop_old_tunnel() {
  pkill -f "[c]loudflared tunnel --url http://127.0.0.1:${PANEL_PORT}" >/dev/null 2>&1 || true
}

ensure_cloudflared
stop_old_tunnel
"${APP_DIR}/scripts/napcat.sh" start
if ! wait_for_port "$(env_file_value NAPCAT_PORT "3001" "${APP_DIR}/.env")" "NapCat OneBot"; then
  echo "[codex_qq] NapCat 已启动但 OneBot 未就绪，通常是 QQ 需要扫码登录。"
  echo "[codex_qq] 二维码: $("${APP_DIR}/scripts/napcat.sh" qrcode)"
fi
start_codex_qq
