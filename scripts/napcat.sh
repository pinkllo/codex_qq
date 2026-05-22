#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${APP_DIR}/.env"
NAPCAT_ROOT_DEFAULT="/root/Napcat"
INSTALLER_URL_DEFAULT="https://nclatest.znin.net/NapNeko/NapCat-Installer/main/script/install.sh"

# shellcheck source=env.sh
source "${APP_DIR}/scripts/env.sh"

NAPCAT_ROOT="$(env_file_value NAPCAT_ROOT "${NAPCAT_ROOT_DEFAULT}" "${ENV_FILE}")"
NAPCAT_PORT="$(env_file_value NAPCAT_PORT "3001" "${ENV_FILE}")"
NAPCAT_QQ_ID="$(env_file_value NAPCAT_QQ_ID "$(env_file_value BOT_QQ "" "${ENV_FILE}")" "${ENV_FILE}")"
NAPCAT_AUTO_INSTALL="$(env_file_value NAPCAT_AUTO_INSTALL "true" "${ENV_FILE}")"
NAPCAT_INSTALLER_URL="$(env_file_value NAPCAT_INSTALLER_URL "${INSTALLER_URL_DEFAULT}" "${ENV_FILE}")"
NAPCAT_SCREEN_NAME="$(env_file_value NAPCAT_SCREEN_NAME "napcat" "${ENV_FILE}")"

is_port_listening() {
  ss -ltn | awk '{print $4}' | grep -Eq "[:.]${1}$"
}

napcat_bin() {
  local configured
  configured="$(env_file_value NAPCAT_QQ_BIN "" "${ENV_FILE}")"
  for candidate in "${configured}" "${NAPCAT_ROOT}/opt/QQ/qq" "/opt/QQ/qq"; do
    [[ -x "${candidate}" ]] && printf '%s\n' "${candidate}" && return
  done
  return 1
}

qrcode_path() {
  local qq_dir
  qq_dir="$(dirname "$(napcat_bin 2>/dev/null || printf '%s/opt/QQ/qq' "${NAPCAT_ROOT}")")"
  printf '%s/resources/app/app_launcher/napcat/cache/qrcode.png\n' "${qq_dir}"
}

install_napcat() {
  [[ "${NAPCAT_AUTO_INSTALL}" == "true" ]] || missing_napcat
  require_command curl
  local installer="/tmp/codex_qq_napcat_install.sh"
  echo "[codex_qq] 安装 NapCat..."
  curl -fsSL "${NAPCAT_INSTALLER_URL}" -o "${installer}"
  bash "${installer}" --docker n --cli y --proxy 0
  napcat_bin >/dev/null || missing_napcat
}

missing_napcat() {
  echo "[codex_qq] 找不到 NapCat QQ 可执行文件。"
  echo "[codex_qq] 请设置 NAPCAT_QQ_BIN，或允许 NAPCAT_AUTO_INSTALL=true 自动安装。"
  exit 1
}

require_command() {
  if command -v "$1" >/dev/null 2>&1; then
    return
  fi
  echo "[codex_qq] 缺少命令: $1"
  exit 1
}

ensure_installed() {
  napcat_bin >/dev/null 2>&1 && return
  install_napcat
}

start_napcat() {
  if is_port_listening "${NAPCAT_PORT}"; then
    echo "[codex_qq] NapCat OneBot ${NAPCAT_PORT} 已在监听。"
    return
  fi
  ensure_installed
  require_command screen
  require_command xvfb-run
  local bin
  bin="$(napcat_bin)"
  echo "[codex_qq] 启动 NapCat..."
  screen -S "${NAPCAT_SCREEN_NAME}" -X quit >/dev/null 2>&1 || true
  screen -dmS "${NAPCAT_SCREEN_NAME}" bash -lc "$(start_command "${bin}")"
}

start_command() {
  local bin="$1"
  if [[ -n "${NAPCAT_QQ_ID}" ]]; then
    printf "xvfb-run -a '%s' --no-sandbox -q '%s'" "${bin}" "${NAPCAT_QQ_ID}"
    return
  fi
  printf "xvfb-run -a '%s' --no-sandbox" "${bin}"
}

stop_napcat() {
  screen -S "${NAPCAT_SCREEN_NAME}" -X quit >/dev/null 2>&1 || true
}

status_napcat() {
  if is_port_listening "${NAPCAT_PORT}"; then
    show_onebot_status
    return
  fi
  echo "[down] NapCat OneBot: ${NAPCAT_PORT}"
  local qr
  qr="$(qrcode_path)"
  [[ -f "${qr}" ]] && echo "[info] NapCat 登录二维码: ${qr}"
}

show_onebot_status() {
  local result
  if result="$(query_onebot_status 2>/dev/null)"; then
    echo "${result}"
    return
  fi
  echo "[warn] NapCat OneBot: ${NAPCAT_PORT} listening, status query failed"
}

query_onebot_status() {
  ONEBOT_URL="ws://127.0.0.1:${NAPCAT_PORT}" \
  ONEBOT_TOKEN="$(env_file_value ONEBOT_ACCESS_TOKEN "" "${ENV_FILE}")" \
  node --input-type=module <<'EOF'
import WebSocket from "ws";

const url = process.env.ONEBOT_URL;
const token = process.env.ONEBOT_TOKEN;
const headers = token ? { Authorization: `Bearer ${token}` } : {};
const ws = new WebSocket(url, { headers });
const timer = setTimeout(() => fail("timeout"), 5000);
let status = null;

ws.on("open", () => {
  ws.send(JSON.stringify({ action: "get_status", params: {}, echo: "status" }));
  ws.send(JSON.stringify({ action: "get_login_info", params: {}, echo: "login" }));
});

ws.on("message", (buffer) => {
  const payload = JSON.parse(buffer.toString());
  if (payload.echo === "status") {
    status = payload.data || {};
  }
  if (payload.echo === "login") {
    finish(payload.data || {});
  }
});

ws.on("error", (error) => fail(String(error.message || error)));

function finish(login) {
  clearTimeout(timer);
  const online = status?.online === true;
  const good = status?.good === true;
  const prefix = online ? "[ok]" : "[warn]";
  const nick = login.nickname ? ` ${login.nickname}` : "";
  console.log(`${prefix} NapCat OneBot: ${process.env.ONEBOT_URL} online=${online} good=${good}${nick}`);
  ws.close();
}

function fail(message) {
  clearTimeout(timer);
  console.error(message);
  ws.close();
  process.exit(1);
}
EOF
  local qr
  qr="$(qrcode_path)"
  [[ -f "${qr}" ]] && printf '[info] NapCat 登录二维码: %s\n' "${qr}"
}

case "${1:-status}" in
  ensure) ensure_installed ;;
  start) start_napcat ;;
  stop) stop_napcat ;;
  status) status_napcat ;;
  qrcode) qrcode_path ;;
  *) echo "Usage: $0 [ensure|start|stop|status|qrcode]" && exit 2 ;;
esac
