#!/usr/bin/env python3
"""
pull-models.py — Pull latest model lists from all 5 active Fleet inference sources.

Sources:
  1. GhostCLI.cloud        (live GET /v1/models)
  2. Google One AI         (T3 Antigravity cache; live-synced by T3 Code)
  3. Cursor                (live `cursor-agent models` if authed, else T3 cache)
  4. xAI / Grok            (live `grok models`, else T3 cache)
  5. OpenCode / Go         (live `opencode models`, else T3 cache)

Outputs:
  - FLEET HUB/models-snapshot.json   (machine-readable canonical catalog)
  - FLEET HUB/INFERENCE-SOURCES.md   (human-readable canonical doc)
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.request
from pathlib import Path

HUB_DIR = Path(__file__).resolve().parent.parent
SNAPSHOT_PATH = HUB_DIR / "models-snapshot.json"
MARKDOWN_PATH = HUB_DIR / "INFERENCE-SOURCES.md"
DASHBOARD_HTML_PATH = HUB_DIR / "fleet-models-dashboard.html"
T3_CACHE_DIR = Path.home() / ".t3" / "caches"


def _now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).astimezone().isoformat(timespec="seconds")


def _file_age_str(path: Path) -> str:
    try:
        mtime = dt.datetime.fromtimestamp(path.stat().st_mtime).astimezone()
        return mtime.strftime("%Y-%m-%d %H:%M")
    except OSError:
        return "unknown"


def _read_t3_cache(name: str) -> tuple[list[str], str]:
    path = T3_CACHE_DIR / f"{name}.json"
    if not path.exists():
        return [], "missing"
    data = json.loads(path.read_text())
    ml = data.get("models") or (data.get("data") or {}).get("models") or []
    models: list[str] = []
    for m in ml:
        if isinstance(m, dict):
            mid = m.get("id") or m.get("slug") or m.get("name")
            if mid:
                models.append(str(mid))
        elif isinstance(m, str):
            models.append(m)
    return sorted(set(models)), f"t3-cache ({_file_age_str(path)})"


def _get_ghostcli_key() -> str | None:
    if os.environ.get("GHOSTCLI_API_KEY"):
        return os.environ["GHOSTCLI_API_KEY"]
    # Try ~/.config/cliproxy/config.yaml without requiring PyYAML
    cfg = Path.home() / ".config" / "cliproxy" / "config.yaml"
    if cfg.exists():
        txt = cfg.read_text(errors="ignore")
        # Grab api-key inside openai-compatibility block for ghostcli
        idx = txt.find("ghostcli.cloud")
        if idx != -1:
            chunk = txt[idx : idx + 800]
            m = re.search(r"api-key:\s*[\"']?([^\s\"']+)[\"']?", chunk)
            if m:
                return m.group(1)
    # Try ~/.zshrc export
    zshrc = Path.home() / ".zshrc"
    if zshrc.exists():
        m = re.search(
            r"export\s+GHOSTCLI_API_KEY=[\"']?([^\s\"'#]+)[\"']?",
            zshrc.read_text(errors="ignore"),
        )
        if m:
            return m.group(1)
    return None


def fetch_ghostcli() -> dict:
    key = _get_ghostcli_key()
    if not key:
        return {
            "id": "ghostcli",
            "name": "GhostCLI.cloud",
            "portability": "portable-api",
            "endpoint": "https://ghostcli.cloud/v1",
            "method": "error (no GHOSTCLI_API_KEY found)",
            "models": [],
        }
    try:
        req = urllib.request.Request(
            "https://ghostcli.cloud/v1/models",
            headers={"Authorization": f"Bearer {key}", "User-Agent": "fleet-pull-models/1.0"},
        )
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode())
        models = sorted({m["id"] for m in data.get("data", []) if isinstance(m, dict) and m.get("id")})
        return {
            "id": "ghostcli",
            "name": "GhostCLI.cloud",
            "portability": "portable-api",
            "endpoint": "https://ghostcli.cloud/v1",
            "method": "live-http",
            "models": models,
        }
    except Exception as e:
        return {
            "id": "ghostcli",
            "name": "GhostCLI.cloud",
            "portability": "portable-api",
            "endpoint": "https://ghostcli.cloud/v1",
            "method": f"error ({e})",
            "models": [],
        }


def fetch_google_one() -> dict:
    models, method = _read_t3_cache("antigravity")
    return {
        "id": "google_one_ai",
        "name": "Google One AI (Antigravity OAuth)",
        "portability": "oauth-locked",
        "endpoint": "antigravity (~/.gemini)",
        "method": method,
        "models": models,
    }


def fetch_cursor() -> dict:
    bin_path = shutil.which("cursor-agent") or str(Path.home() / ".local/bin/cursor-agent")
    if Path(bin_path).exists():
        try:
            proc = subprocess.run(
                [bin_path, "models"], capture_output=True, text=True, timeout=12
            )
            if proc.returncode == 0 and proc.stdout.strip():
                lines = [
                    l.strip().split()[0].lstrip("*- ")
                    for l in proc.stdout.splitlines()
                    if l.strip() and not l.lower().startswith(("available", "default", "error"))
                ]
                models = sorted(set(x for x in lines if x and not x.startswith("#")))
                if models:
                    return {
                        "id": "cursor",
                        "name": "Cursor Subscription",
                        "portability": "client-locked",
                        "endpoint": "cursor (~/.cursor)",
                        "method": "live-cli",
                        "models": models,
                    }
        except Exception:
            pass
    models, method = _read_t3_cache("cursor")
    return {
        "id": "cursor",
        "name": "Cursor Subscription",
        "portability": "client-locked",
        "endpoint": "cursor (~/.cursor)",
        "method": method,
        "models": models,
    }


def fetch_grok() -> dict:
    bin_path = shutil.which("grok") or "/opt/homebrew/bin/grok"
    if Path(bin_path).exists():
        try:
            proc = subprocess.run(
                [bin_path, "models"], capture_output=True, text=True, timeout=12
            )
            if proc.returncode == 0:
                models = []
                in_list = False
                for line in proc.stdout.splitlines():
                    s = line.strip()
                    if s.lower().startswith("available models"):
                        in_list = True
                        continue
                    if in_list and (s.startswith("*") or s.startswith("-")):
                        token = s.lstrip("*- ").split()[0]
                        if token:
                            models.append(token)
                if models:
                    return {
                        "id": "xai_grok",
                        "name": "xAI / Grok",
                        "portability": "client-locked",
                        "endpoint": "grok (~/.grok)",
                        "method": "live-cli",
                        "models": sorted(set(models)),
                    }
        except Exception:
            pass
    models, method = _read_t3_cache("grok")
    return {
        "id": "xai_grok",
        "name": "xAI / Grok",
        "portability": "client-locked",
        "endpoint": "grok (~/.grok)",
        "method": method,
        "models": models,
    }


def fetch_opencode() -> dict:
    bin_path = shutil.which("opencode") or str(Path.home() / ".opencode/bin/opencode")
    if Path(bin_path).exists():
        try:
            proc = subprocess.run(
                [bin_path, "models"], capture_output=True, text=True, timeout=15
            )
            if proc.returncode == 0:
                models = sorted(
                    {
                        line.strip()
                        for line in proc.stdout.splitlines()
                        if line.strip()
                        and "/" in line
                        and not line.strip().startswith("fleet/")
                    }
                )
                if models:
                    return {
                        "id": "opencode",
                        "name": "OpenCode / OpenCode Go",
                        "portability": "client-locked",
                        "endpoint": "opencode (~/.config/opencode)",
                        "method": "live-cli",
                        "models": models,
                    }
        except Exception:
            pass
    models, method = _read_t3_cache("opencode")
    models = [m for m in models if not m.startswith("fleet/")]
    return {
        "id": "opencode",
        "name": "OpenCode / OpenCode Go",
        "portability": "client-locked",
        "endpoint": "opencode (~/.config/opencode)",
        "method": method,
        "models": models,
    }


def render_markdown(snapshot: dict) -> str:
    lines = [
        "# Fleet Inference Sources (Canonical Truth)",
        "",
        f"**Last pulled:** {snapshot['updatedAt']}  ",
        "Auto-generated by `scripts/pull-models.py` from your 5 active inference sources.  ",
        "Machine-readable catalog: `models-snapshot.json`.",
        "",
        "---",
        "",
        "## Summary",
        "",
        "| # | Inference Source | Portability | Pull Method | Models |",
        "|---|------------------|-------------|-------------|--------|",
    ]
    for i, src in enumerate(snapshot["sources"], 1):
        lines.append(
            f"| {i} | **{src['name']}** | `{src['portability']}` | `{src['method']}` | {len(src['models'])} |"
        )

    lines.extend(["", "---", ""])

    for i, src in enumerate(snapshot["sources"], 1):
        lines.append(f"### {i}. {src['name']} *({len(src['models'])} models — `{src['method']}`)*")
        lines.append(f"- **Endpoint / Auth:** `{src['endpoint']}`")
        lines.append(f"- **Portability:** `{src['portability']}`")
        lines.append("")
        if src["models"]:
            lines.append(", ".join(f"`{m}`" for m in src["models"]))
        else:
            lines.append("_No models returned._")
        lines.extend(["", "---", ""])

    lines.extend(
        [
            "## Inactive / Excluded Sources (Do NOT Route To)",
            "- OpenAI / ChatGPT Direct (no active sub)",
            "- Anthropic Direct (no active sub — use via GhostCLI / Google One AI / Cursor / OpenCode Go)",
            "- Kimi Direct, Qwen Direct, Z.ai Direct, Meta Direct, Ollama",
            "",
        ]
    )
    return "\n".join(lines)


def main() -> int:
    prev_map: dict[str, set[str]] = {}
    if SNAPSHOT_PATH.exists():
        try:
            prev = json.loads(SNAPSHOT_PATH.read_text())
            for s in prev.get("sources", []):
                prev_map[s["id"]] = set(s.get("models", []))
        except Exception:
            pass

    fetchers = [
        ("ghostcli", fetch_ghostcli, "portable-api"),
        ("google_one_ai", fetch_google_one, "cliproxy-bridgable"),
        ("cursor", fetch_cursor, "orchestrator-only"),
        ("xai_grok", fetch_grok, "cliproxy-bridgable"),
        ("opencode", fetch_opencode, "cliproxy-bridgable"),
    ]

    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as ex:
        results = list(ex.map(lambda item: {**item[1](), "portability": item[2]}, fetchers))

    snapshot = {
        "version": 1,
        "updatedAt": _now_iso(),
        "sources": results,
    }

    SNAPSHOT_PATH.write_text(json.dumps(snapshot, indent=2) + "\n")
    MARKDOWN_PATH.write_text(render_markdown(snapshot))
    if DASHBOARD_HTML_PATH.exists():
        html_txt = DASHBOARD_HTML_PATH.read_text()
        meta = {
            "ghostcli": ("GhostCLI", "In CLIProxy Now", "var(--chart-1)"),
            "google_one_ai": ("Google One AI", "CLIProxy via OAuth", "var(--chart-2)"),
            "cursor": ("Cursor", "T3 Orchestrator Only", "var(--chart-3)"),
            "xai_grok": ("xAI / Grok", "CLIProxy via api.x.ai", "var(--chart-2)"),
            "opencode": ("OpenCode", "CLIProxy via zen/go/v1", "var(--chart-2)"),
        }
        enriched = {
            "version": snapshot["version"],
            "updatedAt": snapshot["updatedAt"],
            "sources": [
                {
                    **s,
                    "short": meta.get(s["id"], (s["name"], "Client-Locked", "var(--chart-3)"))[0],
                    "portabilityLabel": meta.get(s["id"], (s["name"], "Client-Locked", "var(--chart-3)"))[1],
                    "color": meta.get(s["id"], (s["name"], "Client-Locked", "var(--chart-3)"))[2],
                }
                for s in results
            ],
        }
        new_block = (
            '<script id="fleet-snapshot" type="application/json">\n'
            + json.dumps(enriched, indent=2)
            + "\n  </script>"
        )
        html_txt = re.sub(
            r'<script id="fleet-snapshot" type="application/json">.*?</script>',
            lambda _: new_block,
            html_txt,
            flags=re.S,
        )
        DASHBOARD_HTML_PATH.write_text(html_txt)

    total = sum(len(s["models"]) for s in results)
    print(f"Pulled {total} total model entries across {len(results)} active sources ({snapshot['updatedAt']}):\n")
    for s in results:
        cur = set(s["models"])
        old = prev_map.get(s["id"])
        diff_str = ""
        if old is not None:
            added = sorted(cur - old)
            removed = sorted(old - cur)
            if added or removed:
                parts = []
                if added:
                    parts.append(f"+{len(added)} added: {', '.join(added)}")
                if removed:
                    parts.append(f"-{len(removed)} removed: {', '.join(removed)}")
                diff_str = " | " + "; ".join(parts)
            else:
                diff_str = " | no change"
        else:
            diff_str = " | initial snapshot"
        print(f"  - {s['name']:34s} {len(cur):3d} models [{s['method']}]{diff_str}")

    print(f"\nSaved:\n  - {SNAPSHOT_PATH}\n  - {MARKDOWN_PATH}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
