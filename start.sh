#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${APP_DIR}/.env"
ENV_EXAMPLE="${APP_DIR}/.env.example"

cd "${APP_DIR}"

if [[ ! -f "${ENV_FILE}" ]]; then
  cp "${ENV_EXAMPLE}" "${ENV_FILE}"
  echo "[codex_qq] 已生成小白版 .env，通常无需修改，扫码登录 QQ 即可。"
fi

if [[ ! -d node_modules ]]; then
  echo "[codex_qq] 安装 npm 依赖..."
  npm install
fi

if ! command -v codex >/dev/null 2>&1; then
  echo "[codex_qq] 找不到 codex 命令。请先在 WSL 内安装 Codex CLI："
  echo "npm install -g @openai/codex@latest"
  exit 1
fi

echo "[codex_qq] Codex: $(codex --version)"
echo "[codex_qq] 启动服务..."
exec npm start
