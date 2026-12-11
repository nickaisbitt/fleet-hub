#!/usr/bin/env bash
# verify-fleet.sh — Health check across all fleet nodes
# Usage: ./verify-fleet.sh

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
HUB_DIR="$(dirname "$SCRIPT_DIR")"

NODES=(
  "m5:macbook-air-m5:nickaisbitt"
  "m2:m2macs-macbook-air:m2mac"
)

PASS=0
FAIL=0
WARN=0

check() {
  local label="$1" result="$2"
  if [[ "$result" == "ok" ]]; then
    echo "  ✅ $label"
    PASS=$((PASS + 1))
  elif [[ "$result" == "warn" ]]; then
    echo "  ⚠️  $label"
    WARN=$((WARN + 1))
  else
    echo "  ❌ $label"
    FAIL=$((FAIL + 1))
  fi
}

echo "=== FLEET HUB Health Check ==="
echo ""

for entry in "${NODES[@]}"; do
  IFS=: read -r NAME HOST USER <<< "$entry"
  echo "📍 Node: $NAME ($HOST)"

  # Detect local node: compare against system hostname or Tailscale self-name
  LOCAL_SHORT="$(hostname -s 2>/dev/null || hostname)"
  TS_SELF="$(tailscale status --self 2>/dev/null | awk '{print $2}' || true)"
  HOST_LOWER="$(printf '%s' "$HOST" | tr '[:upper:]' '[:lower:]')"
  LOCAL_LOWER="$(printf '%s' "$LOCAL_SHORT" | tr '[:upper:]' '[:lower:]')"
  TS_LOWER="$(printf '%s' "$TS_SELF" | tr '[:upper:]' '[:lower:]')"
  if [[ "$LOCAL_LOWER" == "$HOST_LOWER" || "$TS_LOWER" == "$HOST_LOWER" ]]; then
    # Local checks — no SSH needed
    check "Node reachable (local)" "ok"
    if [[ -f ~/.claude/settings.json ]]; then check "Claude settings.json exists" "ok"; else check "Claude settings.json exists" "fail"; fi
    if [[ -f ~/.t3/userdata/client-settings.json ]]; then check "T3 client-settings.json exists" "ok"; else check "T3 client-settings.json exists" "fail"; fi
    if [[ -d ~/.claude/proxy ]]; then check "Proxy directory exists" "ok"; else check "Proxy directory exists" "fail"; fi
    if [[ -f ~/.claude/proxy/server.mjs ]]; then check "server.mjs proxy present" "ok"; else check "server.mjs proxy present" "fail"; fi
    if [[ -f ~/.claude/proxy/desktop-proxy.mjs ]]; then check "desktop-proxy.mjs present" "ok"; else check "desktop-proxy.mjs present" "fail"; fi
    if [[ -f ~/.claude/proxy/auto-router.mjs ]]; then check "auto-router.mjs present" "ok"; else check "auto-router.mjs present" "fail"; fi
    SKILL_COUNT=$(ls ~/.claude/skills/ 2>/dev/null | wc -l | tr -d ' ')
    if [[ "$SKILL_COUNT" -gt 10 ]]; then check "Skills installed ($SKILL_COUNT)" "ok"; else check "Skills installed ($SKILL_COUNT)" "warn"; fi
    RULE_COUNT=$(ls ~/.claude/rules/*.md 2>/dev/null | wc -l | tr -d ' ')
    if [[ "$RULE_COUNT" -gt 0 ]]; then check "Custom rules ($RULE_COUNT)" "ok"; else check "Custom rules (0)" "warn"; fi
    if [[ -f ~/.claude/CLAUDE.md ]]; then check "Global CLAUDE.md present" "ok"; else check "Global CLAUDE.md present" "fail"; fi
    CMD_COUNT=$(ls ~/.claude/commands/*.md 2>/dev/null | wc -l | tr -d ' ')
    if [[ "$CMD_COUNT" -gt 0 ]]; then check "Custom commands ($CMD_COUNT)" "ok"; else check "Custom commands (0)" "warn"; fi
    if tailscale status 2>/dev/null | grep -q "active"; then check "Tailscale connected" "ok"; else check "Tailscale connected" "warn"; fi
  else
    # Remote checks via SSH
    if ssh -o ConnectTimeout=5 -o StrictHostKeyChecking=accept-new -o BatchMode=yes "$USER@$HOST" 'echo ok' 2>/dev/null; then
      check "SSH reachable" "ok"

      if ssh "$USER@$HOST" '[[ -f ~/.claude/settings.json ]]' 2>/dev/null; then check "Claude settings.json exists" "ok"; else check "Claude settings.json exists" "fail"; fi
      if ssh "$USER@$HOST" '[[ -f ~/.t3/userdata/client-settings.json ]]' 2>/dev/null; then check "T3 client-settings.json exists" "ok"; else check "T3 client-settings.json exists" "fail"; fi
      if ssh "$USER@$HOST" '[[ -d ~/.claude/proxy ]]' 2>/dev/null; then check "Proxy directory exists" "ok"; else check "Proxy directory exists" "fail"; fi
      if ssh "$USER@$HOST" '[[ -f ~/.claude/proxy/server.mjs ]]' 2>/dev/null; then check "server.mjs proxy present" "ok"; else check "server.mjs proxy present" "fail"; fi
      if ssh "$USER@$HOST" '[[ -f ~/.claude/proxy/desktop-proxy.mjs ]]' 2>/dev/null; then check "desktop-proxy.mjs present" "ok"; else check "desktop-proxy.mjs present" "fail"; fi
      if ssh "$USER@$HOST" '[[ -f ~/.claude/proxy/auto-router.mjs ]]' 2>/dev/null; then check "auto-router.mjs present" "ok"; else check "auto-router.mjs present" "fail"; fi
      REMOTE_CMDS=$(ssh "$USER@$HOST" 'ls ~/.claude/commands/*.md 2>/dev/null | wc -l' 2>/dev/null | tr -d ' ')
      if [[ "${REMOTE_CMDS:-0}" -gt 0 ]]; then check "Custom commands ($REMOTE_CMDS)" "ok"; else check "Custom commands (${REMOTE_CMDS:-0})" "warn"; fi
      REMOTE_SKILLS=$(ssh "$USER@$HOST" 'ls ~/.claude/skills/ 2>/dev/null | wc -l' 2>/dev/null | tr -d ' ')
      if [[ "${REMOTE_SKILLS:-0}" -gt 10 ]]; then check "Skills installed ($REMOTE_SKILLS)" "ok"; else check "Skills installed (${REMOTE_SKILLS:-0})" "warn"; fi
      REMOTE_RULES=$(ssh "$USER@$HOST" 'ls ~/.claude/rules/*.md 2>/dev/null | wc -l' 2>/dev/null | tr -d ' ')
      if [[ "${REMOTE_RULES:-0}" -gt 0 ]]; then check "Custom rules ($REMOTE_RULES)" "ok"; else check "Custom rules (${REMOTE_RULES:-0})" "warn"; fi
      if ssh "$USER@$HOST" '[[ -f ~/.claude/CLAUDE.md ]]' 2>/dev/null; then check "Global CLAUDE.md present" "ok"; else check "Global CLAUDE.md present" "fail"; fi
    else
      check "SSH reachable" "fail"
      check "Claude settings.json exists" "fail"
      check "T3 client-settings.json exists" "fail"
      check "Proxy directory exists" "fail"
      check "Skills installed" "fail"
      check "server.mjs proxy present" "fail"
      check "desktop-proxy.mjs present" "fail"
      check "auto-router.mjs present" "fail"
      check "Custom commands" "fail"
    fi
  fi

  echo ""
done

# Hub repo checks
echo "📦 FLEET HUB Repository"
[[ -f "$HUB_DIR/README.md" ]] && check "README.md present" "ok" || check "README.md present" "fail"
[[ -f "$HUB_DIR/SKILLS.md" ]] && check "SKILLS.md catalog present" "ok" || check "SKILLS.md catalog present" "fail"
[[ -f "$HUB_DIR/config/base.settings.json" ]] && check "Base Claude settings" "ok" || check "Base Claude settings" "fail"
[[ -f "$HUB_DIR/config/base.client-settings.json" ]] && check "Base T3 client settings" "ok" || check "Base T3 client settings" "fail"
PROXY_FILES=$(ls "$HUB_DIR/proxy/"*.mjs 2>/dev/null | wc -l | tr -d ' ')
[[ "$PROXY_FILES" -ge 4 ]] && check "Proxy sources ($PROXY_FILES files)" "ok" || check "Proxy sources ($PROXY_FILES files)" "fail"

echo ""
echo "=== Summary: $PASS passed, $WARN warnings, $FAIL failures ==="
[[ "$FAIL" -eq 0 ]] && exit 0 || exit 1