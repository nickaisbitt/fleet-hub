#!/usr/bin/env bash
# mirror-config.sh — Push FLEET HUB base config to a target node
# Usage: ./mirror-config.sh <node-name>
# Example: ./mirror-config.sh m2

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
HUB_DIR="$(dirname "$SCRIPT_DIR")"
CONFIG_DIR="$HUB_DIR/config"

NODES=(
  "m5:macbook-air-m5:nickaisbitt"
  "m2:m2macs-macbook-air:m2mac"
)

NODE_NAME="${1:-}"
if [[ -z "$NODE_NAME" ]]; then
  echo "Usage: $0 <node-name>"
  echo "Available nodes: ${NODES[*]%%:*}"
  exit 1
fi

# Find node config
NODE_ENTRY=""
for entry in "${NODES[@]}"; do
  IFS=: read -r name host user <<< "$entry"
  if [[ "$name" == "$NODE_NAME" ]]; then
    NODE_ENTRY="$entry"
    break
  fi
done

if [[ -z "$NODE_ENTRY" ]]; then
  echo "Unknown node: $NODE_NAME"
  echo "Available: ${NODES[*]%%:*}"
  exit 1
fi

IFS=: read -r NAME HOST USER <<< "$NODE_ENTRY"
echo "==> Mirroring config to $NAME ($HOST) as $USER"

# Resolve Tailscale IP or use hostname directly
TARGET="$HOST"

# Test connectivity via Bonjour/local hostname first
if ! ssh -o ConnectTimeout=5 -o StrictHostKeyChecking=accept-new -o IdentitiesOnly=yes "$USER@$TARGET" 'echo ok' 2>/dev/null; then
  # Fall back to Tailscale hostname (append .tailbc22f7.ts.net if not already a FQDN)
  TS_TARGET="${HOST}.tailbc22f7.ts.net"
  echo "    Local hostname failed, trying Tailscale ($TS_TARGET)..."
  if ssh -o ConnectTimeout=5 -o StrictHostKeyChecking=accept-new -o IdentitiesOnly=yes "$USER@$TS_TARGET" 'echo ok' 2>/dev/null; then
    TARGET="$TS_TARGET"
    echo "    ✅ Connected via Tailscale"
  else
    echo "ERROR: Cannot reach $HOST or $TS_TARGET via SSH."
    echo "  Check Tailscale status: tailscale status"
    echo "  Or verify SSH keys and remote host availability."
    exit 1
  fi
fi

# Merge base settings with node overrides
MERGED_SETTINGS=$(mktemp)
MERGED_CLIENT=$(mktemp)
trap 'rm -f "$MERGED_SETTINGS" "$MERGED_CLIENT"' EXIT

OVERRIDE="$CONFIG_DIR/nodes/${NAME}.override.json"

# Merge base.settings.json with node override
if [[ -f "$OVERRIDE" ]]; then
  python3 -c "
import json, sys
base_path, override_path, out_path = sys.argv[1:4]
with open(base_path) as f:
    base = json.load(f)
with open(override_path) as f:
    override = json.load(f)

def deep_merge(base, override):
    for key, value in override.items():
        if key in base and isinstance(base[key], dict) and isinstance(value, dict):
            deep_merge(base[key], value)
        elif key in base and isinstance(base[key], list) and isinstance(value, list):
            merged_list = []
            for _item in base[key] + value:
                if _item not in merged_list:
                    merged_list.append(_item)
            base[key] = merged_list
        else:
            base[key] = value
    return base

merged = deep_merge(base, override)
with open(out_path, 'w') as f:
    json.dump(merged, f, indent=2)
print('Merged settings with', len(override), 'override keys')
" "$CONFIG_DIR/base.settings.json" "$OVERRIDE" "$MERGED_SETTINGS"
else
  cp "$CONFIG_DIR/base.settings.json" "$MERGED_SETTINGS"
  echo "No node override found at $OVERRIDE, using base settings"
fi

# Client settings (T3) — no merge needed, just copy base
cp "$CONFIG_DIR/base.client-settings.json" "$MERGED_CLIENT"

# Push files
echo "==> Pushing Claude Code settings..."
ssh -o ConnectTimeout=5 -o BatchMode=yes "$USER@$TARGET" 'if [ -f ~/.claude/settings.json ]; then cp ~/.claude/settings.json ~/.claude/settings.json.pre-mirror.bak; fi' 2>/dev/null || true
rsync -avz --progress "$MERGED_SETTINGS" "$USER@$TARGET:~/.claude/settings.json"

echo "==> Pushing T3 client settings..."
rsync -avz --progress "$MERGED_CLIENT" "$USER@$TARGET:~/.t3/userdata/client-settings.json"

# Push proxy files
echo "==> Pushing proxy infrastructure..."
rsync -avz --progress "$HUB_DIR/proxy/" "$USER@$TARGET:~/.claude/proxy/"

# Sync custom rules
echo "==> Syncing custom rules..."
rsync -avz --progress "$HUB_DIR/rules/" "$USER@$TARGET:~/.claude/rules/"

# Sync global CLAUDE.md (from rules/CLAUDE.md in hub)
if [[ -f "$HUB_DIR/rules/CLAUDE.md" ]]; then
 echo "==> Pushing global CLAUDE.md..."
 rsync -avz --progress "$HUB_DIR/rules/CLAUDE.md" "$USER@$TARGET:~/.claude/CLAUDE.md"
fi

# Sync custom commands
if [[ -d "$HUB_DIR/commands" ]] && ls "$HUB_DIR/commands/"* 1>/dev/null 2>&1; then
 echo "==> Syncing custom commands..."
 ssh -o ConnectTimeout=5 -o BatchMode=yes "$USER@$TARGET" 'mkdir -p ~/.claude/commands'
 rsync -avz --progress "$HUB_DIR/commands/" "$USER@$TARGET:~/.claude/commands/"
fi

# Sync custom hooks
if [[ -d "$HUB_DIR/hooks" ]] && ls "$HUB_DIR/hooks/"* 1>/dev/null 2>&1; then
 echo "==> Syncing custom hooks..."
 rsync -avz --progress "$HUB_DIR/hooks/" "$USER@$TARGET:~/.claude/hooks/"
fi

# Symlink skills (dereference absolute symlinks so remote nodes get actual content)
echo "==> Syncing skills..."
rsync -aLz --progress "$HUB_DIR/skills/" "$USER@$TARGET:~/.claude/skills/"

# Deploy LaunchAgent for proxy auto-start
echo "==> Deploying fleet proxy LaunchAgent..."
PLIST_SRC="$CONFIG_DIR/com.nickaisbitt.fleet-hub-proxy.plist"
if [[ -f "$PLIST_SRC" ]]; then
  TMP_PLIST="$(mktemp)"
  trap 'rm -f "$MERGED_SETTINGS" "$MERGED_CLIENT" "$TMP_PLIST"' EXIT
  sed -e "s/__REMOTE_USER__/$USER/g" -e "s|/Users/nickaisbitt|/Users/$USER|g" "$PLIST_SRC" > "$TMP_PLIST"
  ssh -o ConnectTimeout=5 -o BatchMode=yes "$USER@$TARGET" 'mkdir -p ~/Library/LaunchAgents'
  rsync -avz --progress "$TMP_PLIST" "$USER@$TARGET:~/Library/LaunchAgents/com.nickaisbitt.fleet-hub-proxy.plist"
  ssh -o ConnectTimeout=5 -o BatchMode=yes "$USER@$TARGET" 'launchctl bootout gui/$(id -u)/com.nickaisbitt.fleet-hub-proxy 2>/dev/null; launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.nickaisbitt.fleet-hub-proxy.plist 2>/dev/null || launchctl load ~/Library/LaunchAgents/com.nickaisbitt.fleet-hub-proxy.plist' 
  echo "    LaunchAgent installed and loaded on $NAME"
else
  echo "    ⚠️  No LaunchAgent plist found at $PLIST_SRC"
fi

echo "==> Config mirrored to $NAME successfully"
echo "    Restart T3 Code / Claude Code on $NAME to apply changes."