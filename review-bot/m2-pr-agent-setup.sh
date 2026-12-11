#!/usr/bin/env bash
# m2-pr-agent-setup.sh — Install open-source PR-Agent on the always-on M2 Mac
# Routes through M2's local cliproxy (:8317 -> ghostcli.cloud) so no separate
# upstream config is needed.
#
# Usage (run on M2):
#   bash m2-pr-agent-setup.sh

set -euo pipefail

VENV_DIR="$HOME/pr-agent-venv"
CONF_DIR="$HOME/.pr-agent"
BIN_DIR="$HOME/.local/bin"
PYTHON_BIN="/opt/homebrew/bin/python3.12"

if [[ ! -x "$PYTHON_BIN" ]]; then
  PYTHON_BIN="$(command -v python3)"
fi

echo "==> Creating Python venv at $VENV_DIR using $PYTHON_BIN"
"$PYTHON_BIN" -m venv "$VENV_DIR"
"$VENV_DIR/bin/pip" install --upgrade pip wheel
"$VENV_DIR/bin/pip" install "pr-agent[github] @ git+https://github.com/qodo-ai/pr-agent.git"

mkdir -p "$CONF_DIR" "$BIN_DIR"

cat > "$CONF_DIR/configuration.toml" <<'EOF'
[config]
model = "openai/claude-sonnet-5"
fallback_models = ["openai/claude-opus-5-5", "openai/claude-fable-5.2"]
custom_model_max_tokens = 200000
git_provider = "github"
publish_output = true
verbosity_level = 1

[pr_reviewer]
require_score_review = true
require_security_review = true
require_tests_review = true
num_code_suggestions = 4

[openai]
api_base = "http://127.0.0.1:8317/v1"
EOF

cat > "$BIN_DIR/ghost-pr-review" <<'EOF'
#!/usr/bin/env bash
# Usage: ghost-pr-review <PR_URL> [review|describe|improve|ask "..."]
set -euo pipefail

PR_URL="${1:-}"
CMD="${2:-review}"
shift $(( $# > 2 ? 2 : $# )) || true

if [[ -z "$PR_URL" ]]; then
  echo "Usage: ghost-pr-review <PR_URL> [review|describe|improve|ask]"
  exit 1
fi

if [[ -z "${GHOSTCLI_API_KEY:-}" && -f "$HOME/.config/cliproxy/config.yaml" ]]; then
  GHOSTCLI_API_KEY="$("$HOME/pr-agent-venv/bin/python" -c 'import yaml, os; d=yaml.safe_load(open(os.path.expanduser("~/.config/cliproxy/config.yaml"))); print(d["access"]["api-keys"][0])')"
fi

export GITHUB__USER_TOKEN="${GITHUB_TOKEN:-$(gh auth token)}"
export OPENAI__KEY="${GHOSTCLI_API_KEY:?Set GHOSTCLI_API_KEY or configure ~/.config/cliproxy/config.yaml}"
export OPENAI__API_BASE="${GHOSTCLI_API_BASE:-http://127.0.0.1:8317/v1}"
export CONFIG__MODEL="${PR_AGENT_MODEL:-openai/claude-sonnet-5}"
export CONFIG__FALLBACK_MODELS='["openai/claude-opus-5-5","openai/claude-fable-5.2"]'
export CONFIG__CUSTOM_MODEL_MAX_TOKENS="200000"

exec "$HOME/pr-agent-venv/bin/python" -m pr_agent.cli \
  --pr_url="$PR_URL" \
  "$CMD" "$@"
EOF

chmod +x "$BIN_DIR/ghost-pr-review"

echo "==> Done! PR-Agent installed at $VENV_DIR"
echo "    Config:  $CONF_DIR/configuration.toml"
echo "    Wrapper: $BIN_DIR/ghost-pr-review"
echo ""
echo "Next steps on M2:"
echo "  1. Refresh GitHub auth if needed: gh auth login -h github.com"
echo "  2. Test on any PR: ~/.local/bin/ghost-pr-review https://github.com/<owner>/<repo>/pull/<num>"
