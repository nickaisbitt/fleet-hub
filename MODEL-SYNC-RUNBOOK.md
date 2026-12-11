# Model Sync Runbook

Daily process for keeping fleet/provider model lists current across T3, OpenCode, Claude Code, Codex, and Dirac.

## Schedule
- **T3 scheduled task:** `Daily fleet model sync + coordinator harness tests`
- **Cron:** `0 9 * * *` (09:00 local, America/Toronto)
- **Next/managed by:** T3 scheduler (task id `305674a6-fe55-4fcf-87c8-8d42d327f09a`)
- The scheduled prompt runs the sync, then coordinator-tests each activated model per harness via `delegate_task` (wait, 45s timeout, one sub-thread per model). No new top-level threads.

## Manual run
From the project root:

```bash
python3 '/Users/nickaisbitt/Projects/FLEET HUB/scripts/pull-models.py'
python3 '/Users/nickaisbitt/Projects/FLEET HUB/scripts/fleet-model-sync.py'
```

Check status:
- `/Users/nickaisbitt/Projects/FLEET HUB/model-sync-status.json` (sync report + `tests` results/pass counts)
- `/Users/nickaisbitt/Projects/FLEET HUB/models-snapshot.json` / `INFERENCE-SOURCES.md` (pull-models output)

## What `fleet-model-sync.py` updates
1. **T3 Pi (OpenRouter, free-only)**
   - Source: OpenRouter `/models?max_price=0` intersected with Pi's live RPC catalog (`pi --list-models` / RPC) so only resolvable `:free` models are advertised.
   - Updates: `~/.t3/userdata/settings.json` `providerInstances.pi.config.customModels` (prefixed `openrouter/`), prunes stale `~/.t3/caches/pi.json` slugs, reconciles `providerModelPreferences.pi.hiddenModels`.
   - Wrapper: `/Users/nickaisbitt/.t3/tools/pi-openrouter-free-wrapper.py` (Node 24, `ori pi` passthrough, translates `openrouter/<id>` ↔ Pi `<id>`, filters `get_available_models` to `:free`).

2. **OpenCode enabled providers**
   - Ensures `~/.config/opencode/opencode.json` `enabled_providers` includes `fleet`, `opencode-go`, `opencode`.

3. **GhostCLI.cloud catalog → Claude Code / Codex / Dirac**
   - Source: live gateway `http://127.0.0.1:8789/v1/models` (fallback `GHOST_SET`); excludes `[1m]` aliases.
   - Updates: `claudeAgent` + `codex` `customModels` in `~/.t3/userdata/settings.json`; `GHOST_MODELS` in `/Users/nickaisbitt/.t3/tools/dirac-acp-wrapper.py`.
   - Note: do **not** add Claude-default models (Opus/Sonnet/Haiku/Fable defaults) to Claude Code `~/.claude/settings.json` `customModels`; only non-Claude Ghost extras belong there.

4. **OpenCode fleet provider models (Ghost)**
   - Reconciles `~/.config/opencode/opencode.json` `provider.fleet.models` to live gateway `/v1/models`.
   - Naming: friendly display names (e.g. `Sonnet 5.5`, `GLM 5.3 Flash`, `Hy4`, `DeepSeek V4.1 Flash`, `MiMo V2.6 Pro`, `Astra 6`). No `claude-` prefix on Claude-family display names.
   - Provider label: `Ghost | Fleet Hub Proxy`. Default kept valid (`fleet/claude-sonnet-5` preferred).

5. **T3 OpenCode cache display-name normalization**
   - File: `~/.t3/caches/opencode.json` (T3 refreshes this from the opencode server; step re-applies names).
   - `opencode/*` (Zen/free, no subProvider): `X Free` → `X | Free` (special case: `Muse Ember 1.1 Free` → `Ember 1.1 | Free`).
   - `opencode-go/*`: append ` | Go` (e.g. `Gemini 4 Argon | Go`, `DeepSeek V4 Pro | Go`, `Iceman Contributor Free | Go`).

## Cline (unified) — special spawn handling
- Single T3 entry **Cline** (`acpRegistry_cline_ghost`, display name renamed from “Cline (Ghost)”) with **12 named models**: the 10 Ghost models plus 2 Cline-native free models (`cline-free/nemotron-3.5-super-vl`, `nvidia/nemotron-3.5-lightning-free` — display suffix `| Free`). Ghost entries display with `| Ghost` suffix in Cline only (e.g. `MiMo V2.6 Pro | Ghost`); free entries display `| Free`. The bridge routes by model ID in the background: Ghost IDs → GhostCLI via `openai-compatible`; free IDs → signed-in Cline account via native `cline` provider. Daily sync appends the free entries after the live Ghost catalog and applies the `| Ghost` suffix to Cline Ghost entries (other harnesses keep bare friendly names). Free models require a valid Cline account login in `~/.cline` (re-auth via the real CLI: `~/.t3/tools/cline/3.0.73/npm/lib/node_modules/cline/bin/cline.real auth cline` — T3's Retry sign-in cannot work on this instance because the bridge advertises only its custom `ghost` auth method).
- T3's registry probe bypasses `executableOverride`, so names come from `customModels` merge like Dirac.
- T3 also spawns the **registry cline binary directly** for ACP sessions; real Cline ACP can't use Ghost models. Fix: `bin/cline` in each `~/.t3/tools/cline/*/npm/bin/` is a bash interceptor routing `--acp` to `/Users/nickaisbitt/.t3/tools/cline-ghost-wrapper.sh` (→ `/Users/nickaisbitt/.t3/tools/cline-acp-bridge.py` → cline 3.0.73 CLI with Ghost `openai-compatible` settings). Pristine binary kept as `cline.pristine-backup`. A T3 package reinstall wipes the interceptor — sync step 6 re-applies it.
- Bridge prompt IO must use raw `os.read` buffering (mixing `select` with buffered `readline()` deadlocks).
- Bridge advertises `loadSession: true` and persists transcripts under `~/.t3/tools/cline-bridge-transcripts/<sid>.json`; `session/load` restores session state and replays history as `session/update` notifications before responding (per ACP spec). Fresh delegates use `session/new`; reopened threads use `session/load`. Only ONE `category: "model"` config option may exist (the `model` selector) — see t3code#18586.

## Claude Agent (claudeAgent) specifics
- Routing (2026-12-09): T3 claudeAgent → Claude Code 2.1.332 → `ANTHROPIC_BASE_URL=http://127.0.0.1:8317` (cliproxy) → ghostcli.cloud. Direct-to-Ghost Anthropic endpoint returns 400, so cliproxy translation is load-bearing. Fleetd (:8320) itself forwards Anthropic Messages requests to cliproxy :8317 (proven 2026-12-09: retiring cliproxy broke :8320 Messages with connection-refused) — fleetd is a frontend, not a replacement. CC-CLI custom models use :8320 baseUrl (chat-completions/auto-router path). Both gateways serve identical catalogs (41 ids, 1M advertised); prompt cache is zero through either.
- Junk gateway aliases (`claude-fable-5-dd-*`, x33, plus `claude-fable-5-2`/`claude-sonnet-5.5` dupes) are hidden via T3 `providerModelPreferences.claudeAgent.hiddenModels`.
- Env (in `~/.claude/settings.json`): `CLAUDE_CODE_AUTO_COMPACT_WINDOW=900000` (capped per-model by CC; Enterprise plan = 1M on all models), `CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY=1`, `CLAUDE_CODE_ENABLE_TODO_TOOLS=1`, `ANTHROPIC_CUSTOM_MODEL_OPTION=gpt-6-astra`, `API_TIMEOUT_MS=3000000`.
- Ghost context: Enterprise ($130/mo) plan = **1M on all models** (docs table lists 256k base for Claude family; plan entitlement overrides). Cliproxy template sets `max-context-length: 1048576` per Ghost model so `/v1/models` advertises 1M (render via `~/dotfiles-claude/cliproxy/render.sh`); fleetd :8320 already advertises 1M. Plans: fable=max, astra=enterprise, rest=pro.
- Effort: non-Claude ghost models on claudeAgent support NO effort option (T3 rejects); Claude models default medium in CC; T3 defaultModelSelection = opus-5-5 + ultracode.
- T3 idle compaction: `onReturn` (global).
- Cliproxy retry tuning (template): ghostcli entry `request-retry: 1`, global `routing.retry.max-retry-interval: 5` — fail fast on upstream 429/5xx; Claude Code SDK retries itself (up to 10x). Old setting (3 rounds x ≤30s waits) turned upstream degradation into 60-110s hangs.
- Slowness diagnosis (2026-12-09): raw gateway call = 55-84s for 1 token; direct ghostcli.cloud call = 502 after 110s ⇒ upstream queueing dominant, local startup (plugins/hooks/bare) secondary (bare vs normal CC CLI both ~60-68s, noise-dominated). Hooks in ~/.claude (iTerm cc-status, ralph-loop Stop) apply to T3 sessions too; ralph loop inactive unless `~/.claude/ralph-prompt.txt` exists.

## Codex specifics
- Routing: T3 codex → `codex-ghost-wrapper.sh` (Keychain key, `CODEX_HOME=~/.codex-ghost`) → `config.toml` `[model_providers.ghostcli]` with `wire_api = "responses"`. Tested both base URLs 2026-12-09: `https://ghostcli.cloud/v1` (direct, per Ghost docs) and `http://127.0.0.1:8789/v1` (desktop proxy) — Ghost Responses **streaming** for Astra/Sonnet5/Opus/Fable/Sonnet5.5 was disconnecting on BOTH paths that day (upstream degradation); non-streaming API calls for all 10 models returned 200. Kept `:8789` (proxy normalizes streams + other consumers: opencode fleet baseURL, sync gateway probe).
- Desktop proxy (`proxy/desktop-proxy.mjs`, LaunchAgent `com.nickaisbitt.ghostcli-desktop-proxy`, :8789) aliases 3 models to Claude-style IDs for Desktop clients; Codex uses real IDs.
- Note: `~/.codex/config.toml` (OpenAI home) is separate from `~/.codex-ghost/config.toml` (Ghost home used by wrapper).

## Antigravity (combined) specifics
- Two T3 instances remain **physically separate** (isolated profile dirs + token files); display names unified as `Antigravity | Main` (`antigravity`) and `Antigravity | 2` (`antigravity-aipro`). Merging into one instance is not viable: one instance = one profile dir = one OAuth token; usage limits are probed per instance.
- Instance 2 uses the compiled launcher `~/.t3/tools/agy-aipro/agy` (sets `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`, execs real binary) as `binaryPath` — T3 validates custom binaries (shell scripts rejected). Main uses the default binary.
- Both instances write per-instance `antigravity-oauth-token` files, so Usage → Limits tracks both subscriptions separately. Hidden models aligned across both.
- Quotas are per-account and surface as provider errors (e.g. weekly 100% used); they are not config faults.

## Naming conventions (keep consistent)
| Scope | Pattern | Example |
|---|---|---|
| OpenCode Zen/free | `Name \| Free` | `Iceman \| Free`, `Ember 1.1 \| Free` |
| OpenCode Go | `Name \| Go` | `DeepSeek V4 Pro \| Go` |
| Ghost fleet (OpenCode provider `fleet`) | `Friendly Name \| Ghost` | `Sonnet 5.5 \| Ghost` |
| Claude Code Ghost extras (`~/.claude/settings.json`) | `Friendly Name \| Ghost` (non-Claude-defaults only) | `GLM 5.3-flash \| Ghost` |

## Coordinator harness test (part of daily run)
- Call `orchestrator_capabilities` once, then test every activated model per harness via `mcp__t3_code_direct.delegate_task` (`mode: "wait"`, `timeoutMs: 45000`), one contained sub-thread per model.
- Harnesses: `claudeAgent` (all customModels), `codex` (all customModels), `pi` (all `openrouter/` customModels), `acpRegistry_dirac` (all `GHOST_MODELS` in dirac wrapper).
- Child prompt: `Coordinator harness test. Reply with exactly: <HARNESS>-<SHORT>-OK`.
- Record pass/fail + raw error into `model-sync-status.json` under `tests`.

## Gotchas
- T3 Pi probe requires a real `pi --version >= 1.0.0` (wrapper must not report `ori` version).
- Gateway `/v1/models` returns 403 to default urllib UA; use `User-Agent: fleet-sync/1.0`.
- `opencode.json` is mutated by multiple steps; sync reloads between steps to avoid clobbering.
- T3 may refresh `~/.t3/caches/opencode.json` from the server, resetting display names; step 5 re-applies them.
- Some `:free` OpenRouter models can be transiently 429 rate-limited (upstream shared pool) — treat as infra flake unless persistent.
