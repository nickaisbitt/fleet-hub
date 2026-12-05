# Fleet Harness & Model Routing Inventory

**Last updated:** 2026-11-30
**Upstream provider:** ghostcli.cloud (OpenAI-compatible `/v1/chat/completions`)

---

## Available Upstream Models (ghostcli.cloud)

| Model ID | Type | Notes |
|----------|------|-------|
| `claude-fable-5.2` | Anthropic Fable | ✅ Current default |
| `claude-opus-5-5` | Anthropic Opus | ✅ Working |
| `claude-sonnet-5` | Anthropic Sonnet | ⚠️ No "5.5" exists upstream |
| `gpt-6-astra` | OpenAI GPT | ✅ Working |
| `z-ai/glm-5.3` | Zhipu GLM | ✅ Available |
| `z-ai/glm-5.3-flash` | Zhipu GLM Flash | ✅ Available |
| ~~`claude-haiku-*`~~ | — | ❌ NOT available on ghostcli.cloud |

---

## Harness Inventory

### 1. T3 Code (Primary Desktop Harness)

**Config files:**
- `~/.t3/caches/claudeAgent.json` — Main model manifest (118KB)
- `~/.t3/userdata/usage-model-rates.json` — LiteLLM provider mappings

**Current models:**
| Display Name | Aliases | Status |
|-------------|---------|--------|
| Claude Opus 5.5 | `opus`, `opus-5.5`, `claude-opus-5.5` | ✅ DEFAULT |
| Claude Sonnet 5.5 | `sonnet`, `sonnet-5.5`, `claude-sonnet-5.5` | ✅ Routes to `claude-sonnet-5` |
| Claude Fable 5.2 | `fable`, `fable-5.2`, `claude-fable-5.2` | ✅ Active |
| Claude Haiku 5.5 | `haiku`, `haiku-5.5`, `claude-haiku-5.5` | ⚠️ Will fail (no upstream) |
| gpt-6-astra | — | ✅ Active |
| Claude Fable 5.1 | `fable-5.1`, `claude-fable-5.1` | LEGACY (marked) |

**Agent tool enum:** Only accepts `sonnet|opus|haiku|fable` — resolves via claudeAgent.json aliases.

---

### 2. Dirac (Secondary Harness)

**Config files:**
- `~/.dirac/data/globalState.json` — Main state (modelProviderPresets, openAiCompatibleProfiles)
- `~/.dirac/data/acp-session-runtime-configs/*.json` — Per-session configs (169 fixed)
- `~/.t3/caches/acpRegistry_dirac.json` — T3 ACP registry entry

**Current models (after cleanup):**
| Model Slug | Display Name | Status |
|-----------|-------------|--------|
| `gpt-6-astra` | GPT-6 Astra | ✅ DEFAULT |
| `claude-opus-5-5` | Claude Opus 5.5 | ✅ Active |
| `claude-fable-5.2` | Claude Fable 5.2 | ✅ Active (was 5.1) |
| `claude-sonnet-5` | Claude Sonnet 5 | ✅ Active |

**Fixed:** 169 session runtime configs + globalState + ACP registry updated from Fable 5.1 → 5.2.

---

### 3. Codex (via T3 Cache)

**Config file:** `~/.t3/caches/codex.json` (77KB)

**Current models:**
| Model | Status |
|-------|--------|
| GPT-6-Astra | ✅ DEFAULT |
| GPT-6.1-Sol | ✅ Active |
| GPT-6-Luna | ✅ Active |
| claude-opus-5-5 | ✅ Active |
| claude-fable-5.2 | ✅ Active |
| claude-sonnet-5 | ✅ Active |
| z-ai/glm-5.3-flash | ✅ Active |

---

### 4. Cursor (via T3 Cache)

**Config file:** `~/.t3/caches/cursor.json` (48KB)

**Notable models:** 50+ entries including Claude, GPT, Gemini, Grok, Muse, Kimi, GLM families.
- Claude Fable 5.2: ✅ Present
- Claude Fable 5.1: Still listed (legacy, not removed by T3)
- Many third-party models route through their native providers, not ghostcli.cloud

---

### 5. OpenCode (via T3 Cache)

**Config file:** `~/.t3/caches/opencode.json` (31KB)

**Fleet-specific models:**
| Model | Status |
|-------|--------|
| Claude Opus 5.5 (Fleet) | ✅ Active |
| Claude Sonnet 5 (Fleet) | ✅ Active |
| Claude Fable 5.1 (Fleet) | ⚠️ Stale slug `fleet/claude-fable-5.1` |
| GLM-5.3 / GLM-5.3-Flash | ✅ Active |
| GPT-6 Luna | ✅ Active |

**Note:** Has many free/contributor-tier models that don't route through ghostcli.cloud.

---

### 6. Pi (via T3 Cache)

**Config file:** `~/.t3/caches/pi.json` (16KB)

**Models:** Minimal set — Pi default, gpt-6-astra, z-ai/glm-5.3.

---

### 7. Grok (via T3 Cache)

**Config file:** `~/.t3/caches/grok.json` (70KB)

**Models:** Grok 4.7 (DEFAULT), Grok 4.7 Fast, Grok 4.6, Grok 4.5.
Routes through xAI, not ghostcli.cloud.

---

### 8. Antigravity (via T3 Cache)

**Config file:** `~/.t3/caches/antigravity.json` (3KB)

**Models:** Gemini 3.8 Flash variants (High/Medium/Low), Claude Sonnet/Opus 4.6 Thinking, GPT-OSS 120B.
Primarily Google/Gemini routing.

---

### 9. Kiro (via T3 Cache)

**Config file:** `~/.t3/caches/kiro.json` (1KB)

**Models:** Single "Kiro default" entry. AWS/Amazon routing.

---

### 10. Muse (via T3 Cache)

**Config file:** `~/.t3/caches/muse.json` (641B)

**Models:** Empty/minimal. Legacy harness.

---

### 11. FX (via T3 Cache)

**Config file:** `~/.t3/caches/fx.json` (2KB)

**Models:** Single "Default" entry.

---

### ACP Agent Harnesses (via T3)

These are agent protocols registered with T3, each with their own model routing:

| Agent | Registry File | Default Model | Notes |
|-------|--------------|---------------|-------|
| Cline | `acpRegistry_cline.json` | Ghost CLI (OpenAI-compatible) | Routes through cliproxy |
| DeepAgents | `acpRegistry_deepagents.json` | Default | Multi-mode (agent/plan/ask) |
| Devin | `acpRegistry_devin.json` | Default | Code/Smart/Ask/Plan modes |
| Auggie CLI | `acpRegistry_auggie_cli.json` | Default | Full/Ask modes |
| GLM Agent | `acpRegistry_glm_agent.json` | Default | Zhipu GLM routing |
| Dirac | `acpRegistry_dirac.json` | GPT-6 Astra | See Dirac section above |

---

## Proxy Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    HARNESS LAYER                            │
│  T3 Code │ Dirac │ Codex │ Cursor │ OpenCode │ Pi │ etc.   │
└──────────────────────────┬──────────────────────────────────┘
                           │ model name (varies by harness)
                           ▼
┌─────────────────────────────────────────────────────────────┐
│              AUTO-ROUTER (port 8790)                        │
│  ~/Projects/FLEET HUB/proxy/auto-router.mjs (source)       │
│  ~/.claude/proxy/auto-router.mjs (deployed)                │
│  ~/Library/Application Support/GhostCLI Auto Router/...    │
│                                                             │
│  Maps friendly names → upstream model IDs:                  │
│  'ghost-fable' → 'claude-fable-5.2'                        │
│  'ghost-opus'  → 'claude-opus-5-5'                         │
│  'ghost-sonnet'→ 'claude-sonnet-5'                          │
└──────────────────────────┬──────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────────┐
│              CLIPROXY (port 8317)                           │
│  Binary: /opt/homebrew/bin/cliproxyapi                      │
│  Template: ~/dotfiles-claude/cliproxy/config.yaml.tmpl     │
│  Rendered: ~/.config/cliproxy/config.yaml                   │
│                                                             │
│  Alias remapping (client → upstream):                       │
│  claude-sonnet-5.5 → claude-sonnet-5                        │
│  claude-sonnet-5-5 → claude-sonnet-5                        │
│  claude-fable-5-2  → claude-fable-5.2 (passthrough)         │
│  claude-opus-5-5   → claude-opus-5-5 (passthrough)          │
└──────────────────────────┬──────────────────────────────────┘
                           │ Bearer token auth
                           ▼
┌─────────────────────────────────────────────────────────────┐
│              GHOSTCLI.CLOUD (upstream)                       │
│  https://ghostcli.cloud/v1/chat/completions                 │
│  OpenAI-compatible API                                      │
│                                                             │
│  Available: fable-5.2, opus-5-5, sonnet-5,                 │
│             gpt-6-astra, glm-5.3, glm-5.3-flash             │
└─────────────────────────────────────────────────────────────┘
```

---

## Known Issues & Limitations

1. **Haiku 5.5 unavailable:** ghostcli.cloud does not serve any Haiku model. T3's "Claude Haiku 5.5" selector will fail at the upstream level. No fix possible without upstream adding the model.

2. **Sonnet version mismatch:** T3 displays "Sonnet 5.5" but ghostcli.cloud only has `claude-sonnet-5`. Cliproxy aliases bridge this gap transparently.

3. **T3 cache files are managed:** Files like `claudeAgent.json`, `cursor.json`, `opencode.json` still contain legacy Fable 5.1 entries. These are regenerated by T3 and should not be manually edited — they'll update on next T3 refresh.

4. **OpenCode Fleet slug stale:** `fleet/claude-fable-5.1` in opencode.json needs T3-side update.

5. **Dirac historical logs:** 50+ `.jsonl` and `.log` files contain Fable 5.1 references. These are immutable conversation history and should NOT be modified.

6. **Dirac startup and authentication repaired (2026-11-30):** The T3-managed Dirac 0.6.3 package's nested `dist/node_modules/web-tree-sitter/package.json` was missing `"type": "module"`, causing a startup crash on Node 20. This was patched locally and may need reapplying after a Dirac reinstall or update. All 10 GhostCLI profiles in `~/.dirac/data/globalState.json` were also updated to use the current credential from `~/.ghostcli/credentials.json`; the previous five stale keys and five empty keys caused 401 retry loops.

7. **Codex proxy repaired (2026-11-30):** Codex uses `http://127.0.0.1:8789/v1`, served by `com.nickaisbitt.ghostcli-desktop-proxy`. Its LaunchAgent pointed to the dangling `/opt/homebrew/bin/node` symlink and was updated to `/usr/local/bin/node`, then reloaded. Direct Codex and T3-delegated Codex/Dirac smoke tests passed after the repairs.

8. **All GhostCLI models enabled for Codex (2026-11-30):** `providerInstances.codex.config.customModels` in `~/.t3/userdata/settings.json` now includes all nine custom GhostCLI models; `gpt-6-astra` was already advertised. This makes the complete ten-model set selectable through the Codex harness. A T3-delegated smoke test confirmed `XiaomiMiMo/MiMo-V2.6-Pro` executes through Codex.

---

## Maintenance Commands

```bash
# Re-render cliproxy after editing template
cd ~/dotfiles-claude/cliproxy && bash render.sh

# Check for stale Fable refs in active configs
grep -rl "fable-5.1\|fable-5-1" ~/.dirac/data/globalState.json ~/.t3/caches/acpRegistry_*.json ~/dotfiles-claude/cliproxy/config.yaml.tmpl

# Verify auto-router consistency
diff ~/Projects/FLEET\ HUB/proxy/auto-router.mjs ~/.claude/proxy/auto-router.mjs
diff ~/Projects/FLEET\ HUB/proxy/auto-router.mjs ~/Library/Application\ Support/GhostCLI\ Auto\ Router/router.mjs

# Test model via coordinator
curl -s http://localhost:8317/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{"model":"claude-fable-5.2","messages":[{"role":"user","content":"say hi"}],"max_tokens":10}'
```

---

## Config File Locations Quick Reference

| Component | Path | Editable? |
|-----------|------|-----------|
| Cliproxy template | `~/dotfiles-claude/cliproxy/config.yaml.tmpl` | ✅ Yes (then render) |
| Cliproxy rendered | `~/.config/cliproxy/config.yaml` | ❌ No (auto-generated) |
| Auto-router source | `~/Projects/FLEET HUB/proxy/auto-router.mjs` | ✅ Yes (then deploy) |
| Auto-router deployed | `~/.claude/proxy/auto-router.mjs` | ❌ Copy from source |
| Auto-router fleetd | `~/Library/Application Support/GhostCLI Auto Router/router.mjs` | ❌ Copy from source |
| Dirac state | `~/.dirac/data/globalState.json` | ✅ Yes |
| T3 model manifest | `~/.t3/caches/claudeAgent.json` | ⚠️ T3-managed |
| T3 usage rates | `~/.t3/userdata/usage-model-rates.json` | ⚠️ T3-managed |
| GhostCLI creds | `~/.ghostcli/credentials.json` | ❌ Secret |
---

## Prompt Suggestion Support (Composer Ghost Text)

| Harness | Native suggestion? | Notes |
|---------|-------------------|-------|
| Codex | ✅ Native | T3 Codex adapter uses `thread/sample`. |
| Claude Code / T3 Claude | ✅ Native + mod | T3 Claude adapter maps SDK `prompt_suggestion`; fleet-suggest mod provides model-backed fallback. |
| Gemini / Antigravity | ⚠️ Hook-based | `~/.gemini/config/plugins/fleet-suggest` injects suggestion via PostInvocation hook. |
| Cursor, Dirac, OpenCode, Grok, Muse, Pi, Kiro, ACP providers | ❌ None | No documented composer-suggestion extension point; would require vendor-side changes. |
