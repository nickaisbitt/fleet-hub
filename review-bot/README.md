# GhostCLI Code Review (CodeRabbit Replacement)

Two zero-subscription review workflows powered by `ghostcli.cloud`:

## 1. In-Editor / T3 Code Coordinator (`ghost-review` skill)
- **Skill:** `~/.agents/skills/ghost-review/SKILL.md` (symlinked into `FLEET HUB/skills/ghost-review` and `~/.claude/skills/ghost-review`)
- **How it works:** Dispatches read-only `delegate_task` (`role: "review"`) reviews to your existing `ghostcli.cloud`-backed ACP agents:
  - Fast pass: `acpRegistry_dirac` (`claude-fable-5.2`)
  - Deep / security pass: `acpRegistry_dirac` (`claude-opus-5-5`)
  - Cross-model 2nd opinion: `pi` (`ghost/gpt-6-astra`) or `acpRegistry_cline` (`openai-compatible`)
- **CodeRabbit disabled:** `coderabbit@claude-plugins-official` set to `false` in `~/.claude/settings.json`.

## 2. Open-Source GitHub PR Bot (Qodo `pr-agent` + `ghostcli.cloud`)

### A. GitHub Actions (zero hosting)
Copy `pr-agent-github-action.yml` into any repo at `.github/workflows/pr-agent.yml` and add a single repo secret:
- `GHOSTCLI_API_KEY` — your `ghostcli.cloud` API key

Every PR automatically gets a walkthrough + inline review comments, and you can comment `/review`, `/describe`, `/improve`, or `/ask <question>` on any PR.

### B. Always-On M2 Mac (`m2-ai`)
Run `m2-pr-agent-setup.sh` on M2 to install `pr-agent` in `~/pr-agent-venv` pointed at M2's local `cliproxy` (`http://127.0.0.1:8317/v1`).
Then run from M2 (or over SSH from M5):
```bash
ssh m2-ai '~/.local/bin/ghost-pr-review https://github.com/<owner>/<repo>/pull/<num>'
```
