#!/usr/bin/env bash
# Opens an SSH tunnel from localhost:32768 to the production MySQL on the
# Hostinger VPS (127.0.0.1:32768). MySQL is never exposed publicly.
#
#   ./scripts/db-tunnel.sh            # foreground (Ctrl+C to close)
#   LOCAL_DB_PORT=32769 ./scripts/db-tunnel.sh
#
# The local .env DB_* values point at 127.0.0.1:32768 through this tunnel.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
API_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

# SSH_HOST / SSH_USER / SSH_KEY come from the environment or ../.deploy.env.
[[ -f "$API_DIR/../.deploy.env" ]] && source "$API_DIR/../.deploy.env"

ssh_user="${SSH_USER:-root}"
ssh_host="${SSH_HOST:-}"
ssh_key="${SSH_KEY:-$HOME/.ssh/id_ed25519_hostinger}"
local_port="${LOCAL_DB_PORT:-32768}"
remote_host="${REMOTE_DB_HOST:-127.0.0.1}"
remote_port="${REMOTE_DB_PORT:-32768}"

if [[ -z "$ssh_host" ]]; then
  echo "ERROR: SSH_HOST is not set. Add it to ../.deploy.env or export it." >&2
  exit 1
fi

echo "Tunnelling localhost:${local_port} -> ${ssh_host}:${remote_host}:${remote_port}"
echo "Reconnects automatically if the link drops. Press Ctrl+C to close."
trap 'echo; echo "Tunnel closed."; exit 0' INT TERM

ssh_cmd=(ssh -i "$ssh_key"
  -o IdentitiesOnly=yes
  -o StrictHostKeyChecking=accept-new
  -o ExitOnForwardFailure=yes
  -o ConnectTimeout=10
  -o ServerAliveInterval=10
  -o ServerAliveCountMax=2
  -o TCPKeepAlive=yes
  -o Compression=no
  -N -L "${local_port}:${remote_host}:${remote_port}" "${ssh_user}@${ssh_host}")
# Keep the Mac awake while tunnelling — an idle sleep silently kills the tunnel
# and with it every pooled MySQL connection in the local API.
if command -v caffeinate >/dev/null 2>&1; then
  ssh_cmd=(caffeinate -i "${ssh_cmd[@]}")
fi

# An ssh client that died without releasing the forwarded port leaves an orphan
# holding it, after which every retry fails with "Address already in use". Clear
# any stale listener for this port before each attempt.
free_port() {
  if command -v lsof >/dev/null 2>&1; then
    local pids
    pids="$(lsof -nP -tiTCP:"$local_port" -sTCP:LISTEN 2>/dev/null || true)"
    if [[ -n "$pids" ]] && [[ "$pids" != "$$" ]]; then
      # shellcheck disable=SC2086
      kill -9 $pids 2>/dev/null || true
      sleep 1
    fi
  fi
}

while true; do
  free_port
  "${ssh_cmd[@]}" || true
  echo "Tunnel dropped — reconnecting in 3s…"
  sleep 3
done
