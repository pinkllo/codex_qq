#!/usr/bin/env bash
set -euo pipefail

codex_pids="$(ss -ltnp 'sport = :8313' | sed -n 's/.*pid=\([0-9]\+\).*/\1/p' | sort -u)"
if [[ -n "${codex_pids}" ]]; then
  kill ${codex_pids}
fi
panel_pids="$(ss -ltnp 'sport = :8314' | sed -n 's/.*pid=\([0-9]\+\).*/\1/p' | sort -u)"
if [[ -n "${panel_pids}" ]]; then
  kill ${panel_pids}
fi
pkill -f "[c]loudflared tunnel --url http://127.0.0.1:8314" >/dev/null 2>&1 || true
"$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/scripts/napcat.sh" stop

echo "[codex_qq] 已停止 codex_qq、Web 面板、cloudflared 和 NapCat screen 会话。"
