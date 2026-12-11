#!/usr/bin/env bash
# enroll-node.sh — Bootstrap a new machine into the FLEET HUB fleet
# Usage: ./enroll-node.sh <node-name> <tailscale-hostname> [ssh-user]
# Example: ./enroll-node.sh m2 m2macs-macbook-air nickaisbitt

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
HUB_DIR="$(dirname "$SCRIPT_DIR")"

NODE_NAME="${1:-}"
HOST="${2:-}"
USER="${3:-nickaisbitt}"

if [[ -z "$NODE_NAME" || -z "$HOST" ]]; then
  echo "Usage: $0 <node-name> <tailscale-hostname> [ssh-user]"
  echo "Example: $0 m2 m2macs-macbook-air nickaisbitt"
  exit 1
fi

echo "==> Enrolling node: $NODE_NAME ($HOST) as $USER"

# Test connectivity
if ! ssh -o ConnectTimeout=5 -o StrictHostKeyChecking=accept-new "$USER@$HOST" 'echo ok' 2>/dev/null; then
  echo "ERROR: Cannot reach $HOST via SSH."
  echo "  1. Ensure Tailscale is running on both machines: tailscale status"
  echo "  2. Ensure Remote Login is enabled on the target (System Settings > General > Sharing)"
  echo "  3. Ensure your SSH key is authorized: ssh-copy-id $USER@$HOST"
  exit 1
fi

echo "==> SSH connection verified"

# Preflight: mirror-config.sh only knows its hardcoded NODES table. Refuse
# early (before pushing any files) for a genuinely new node.
if ! grep -qE "^[[:space:]]*\"${NODE_NAME}:" "$SCRIPT_DIR/mirror-config.sh" 2>/dev/null; then
  echo "ERROR: Node '$NODE_NAME' is not registered in scripts/mirror-config.sh NODES."
  echo "  Add \"$NODE_NAME:$HOST:$USER\" to that table first, then re-run enrollment."
  exit 1
fi

# Create remote directories
echo "==> Creating remote directory structure..."
ssh "$USER@$HOST" 'mkdir -p ~/.claude/proxy ~/.claude/skills ~/.t3/userdata'

# Push proxy infrastructure
echo "==> Deploying proxy services..."
rsync -avz --progress "$HUB_DIR/proxy/" "$USER@$HOST:~/.claude/proxy/"

# Push config
echo "==> Deploying base configuration..."
"$SCRIPT_DIR/mirror-config.sh" "$NODE_NAME"

# Register node in mirror-config.sh if not already present
if ! grep -q "^.*:${HOST}:" "$SCRIPT_DIR/mirror-config.sh" 2>/dev/null; then
  echo ""
  echo "NOTE: Add this node to scripts/mirror-config.sh NODES array for future syncs:"
  echo "  \"$NODE_NAME:$HOST:$USER\""
fi

echo ""
echo "==> Node $NODE_NAME enrolled successfully!"
echo "    Next steps:"
echo "    1. Restart T3 Code / Claude Code on $HOST"
echo "    2. Verify proxy services start correctly"
echo "    3. Run './scripts/verify-fleet.sh' to confirm health"