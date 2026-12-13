# Fleet Hub

**Fleet Hub** is a multi-node AI agent orchestration platform that manages Claude Code, Cursor, and other AI coding agents across a distributed fleet of machines. It provides centralized configuration, proxy infrastructure, skill management, and real-time health monitoring.

## Key Features

- **Multi-node orchestration** — Manage AI agents across multiple machines via Tailscale
- **Centralized configuration** — Single source of truth for harness settings, skills, rules, and commands
- **Proxy infrastructure** — Reverse proxies for GhostCLI, Claude Desktop, and OpenAI-compatible APIs
- **Real-time monitoring** — Fleet Portal dashboard with health indicators and service status
- **Config mirroring** — Automatic sync of settings across fleet nodes
- **Skill management** — Canonical skill store with fleet-wide deployment support
- **Model routing** — Smart model selection and routing for different AI providers

## Fleet Topology

| Node | Tailscale Hostname | IP | Role |
|------|-------------------|-----|------|
| MacBook Air M5 | macbook-air-m5 | 100.74.222.122 | Primary dev machine (source of truth) |
| MacBook Air M2 | m2macs-macbook-air | 100.106.153.25 | Secondary / mirror node |
| iPhone 18 Pro | iphone181 | 100.126.122.59 | Mobile (offline most of the time) |

All nodes connect via **Tailscale** + same WiFi LAN. Config changes on M5 are pushed to M2 via `scripts/mirror-config.sh`.

## Directory Structure

```
FLEET HUB/
├── proxy/ # GhostCLI reverse proxy infrastructure
│ ├── server.mjs # Lightweight HTTP→HTTPS proxy (port 18765)
│ ├── desktop-proxy.mjs # Claude Desktop Anthropic API adapter (port 8789)
│ ├── dns-fallback.mjs # Cloudflare DNS fallback for ghostcli.cloud
│ └── auto-router.mjs # OpenAI Chat Completions router for Cursor (port 8790)
├── config/ # Single source of truth for harness settings
│ ├── base.settings.json # Shared Claude Code permissions & MCP servers
│ ├── base.client-settings.json # Shared T3 UI/runtime preferences
│ └── nodes/ # Per-node override deltas (see nodes/README.md)
├── skills/ # Canonical skill store (synced to ~/.claude/skills/ on each node)
├── agents/ # Shared agent definitions
├── rules/ # Custom rules + global CLAUDE.md
│ ├── CLAUDE.md # Global instructions for all projects
│ └── context7.md # Context7 MCP documentation lookup rule
├── commands/ # Custom slash commands (synced to ~/.claude/commands/)
├── hooks/ # Fleet-wide hooks (synced to ~/.claude/hooks/)
├── scripts/
│ ├── mirror-config.sh # Push M5 → M2 config sync
│ ├── enroll-node.sh # Bootstrap a new fleet node
│ └── verify-fleet.sh # Health check across all nodes
├── README.md
└── SKILLS.md # Full skill catalog with categories and recommendations
```

## Proxy Services

Three GhostCLI proxy components run locally on each node:

| Service | Port | Purpose |
|---------|------|---------|
| `server.mjs` | 18765 | Generic reverse proxy to ghostcli.cloud with model alias rewriting |
| `desktop-proxy.mjs` | 8789 | Anthropic Messages API adapter for Claude Desktop |
| `auto-router.mjs` | 8790 | OpenAI Chat Completions router for Cursor with smart model selection |

Start any proxy: `node proxy/<service>.mjs`

## Config Mirroring

Edit settings on M5, then push to M2:

```bash
./scripts/mirror-config.sh m2
```

This merges `config/base.*.json` with any node-specific overrides in `config/nodes/` and rsyncs to the target machine over Tailscale.

## Skills

See [SKILLS.md](SKILLS.md) for the full catalog of available skills, categorized by recommendation level for fleet-wide deployment.

Skills in this repo are the canonical copy. On each node, `~/.claude/skills/` should symlink to `FLEET HUB/skills/<name>` so adding a skill once makes it available everywhere.

## Fleet Portal

The Fleet Portal is a unified browser-based dashboard that aggregates all fleet management interfaces into a single tabbed view. It exists to eliminate the need to bookmark and switch between multiple localhost ports when monitoring or operating the fleet. Instead of opening four separate tabs for fleet status, CLI proxy management, model listings, and router health, operators get one URL with real-time service health indicators.

### Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│ Browser (http://agent or http://127.0.0.1:8080) │
│ │
│ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ │
│ │ Fleet Status │ │ CLI Proxy │ │ Models │ ← Tabs │
│ │ Tab │ │ Tab │ │ Tab │ │
│ └──────┬───────┘ └──────┬───────┘ └──────┬───────┘ │
│ │ iframe │ iframe │ iframe │
└─────────┼─────────────────┼─────────────────┼───────────────────┘
│ │ │
│ ▼ ▼ ▼
│ ┌─────────────┐ ┌─────────────┐ ┌─────────────────┐
│ │ fleetd │ │ cliproxy │ │ desktop-proxy │
│ │ :8320 │ │ :8317 │ │ :8789 │
│ └─────────────┘ └─────────────┘ └─────────────────┘
│ │
│ ┌──────┴──────┐
│ │ auto-router │
│ │ :8790 │
│ └─────────────┘

fleet-portal.mjs (:80) serves only the shell HTML + /healthz.
Iframes reach backends directly via 127.0.0.1:port (no proxying).
```

### Accessing the Portal

The portal binds to `127.0.0.1:80` by default. Access it via:

- **With pf redirect** (recommended): `http://agent` in any browser on the same machine
- **Direct**: `http://127.0.0.1:8080` or `http://localhost:8080`
- **Alternate port**: set `FLEET_PORTAL_PORT=8080` and access at `http://127.0.0.1:808080`

### Setting Up the pf Redirect

The `http://agent` hostname requires a local port-forward rule. On macOS:

```bash
# Add to /etc/pf.conf (requires sudo)
rdr pass on lo0 inet proto tcp from any to agent port 8080 -> 127.0.0.1 port 8080

# Or use a simpler approach: add "agent" to /etc/hosts and use port 8080 directly
echo '127.0.0.1 agent' | sudo tee -a /etc/hosts
```

If running the portal on a non-privileged port (e.g., 8080), forward that port instead:

```bash
echo '127.0.0.1 agent' | sudo tee -a /etc/hosts
# Then access at http://agent:8080
```

### Restarting the Service

```bash
# Stop existing instance
pkill -f 'fleet-portal.mjs'

# Start (port 8080 requires sudo)
sudo nohup node "/Users/nickaisbitt/Projects/FLEET HUB/proxy/fleet-portal.mjs" > /tmp/fleet-portal.log 2>&1 &
```

A restart is required after editing `fleet-portal.html` because the HTML is read once at startup.

### Logs

Portal logs go to stdout/stderr. When started with `nohup` as shown above, they are captured at `/tmp/fleet-portal.log`.

```bash
tail -f /tmp/fleet-portal.log
```

### Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| `EACCES` on start | Port 8080 requires root | Use `sudo` or set `FLEET_PORTAL_PORT=8080` |
| Blank page after edit | HTML cached at startup | Restart the service |
| All LEDs red | Backends not running | Start each backend independently; the portal does not manage them |
| "Refused to connect" in iframe | CSP `frame-src` mismatch | Verify the backend port matches the CSP directive in `fleet-portal.html` |
| Health checks flaky | Backend slow under load | Increase timeout in `checkHealth()` or investigate backend performance |

For detailed operational procedures, see [proxy/PORTAL.md](proxy/PORTAL.md).
