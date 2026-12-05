# Node Override Configuration

Per-node settings deltas live here. When `mirror-config.sh` runs, it deep-merges `base.settings.json` with `<node-name>.override.json` before pushing to the target.

## File Naming

Name files after the node's short name (the first field in `scripts/mirror-config.sh`'s `NODES` array):
- `m5.override.json` — MacBook Air M5 overrides
- `m2.override.json` — MacBook Air M2 overrides

## Override Format

Overrides use the same JSON structure as `base.settings.json`. Only keys you want to change or add need to be present.

### Example: `m2.override.json`

```json
{
  "permissions": {
    "allow": [
      "Bash(xcodebuild:*)",
      "mcp__xcode__*"
    ]
  }
}
```

This adds Xcode-specific permissions to M2 without affecting the base permission set.

### Merge Behavior

- **Objects**: recursively merged (override keys win on conflict)
- **Arrays**: concatenated and deduplicated
- **Scalars**: override value replaces base value

## When to Use Overrides

- Machine-specific MCP servers (e.g., Xcode on macOS, Docker on Linux)
- Node-specific environment variables
- Experimental permissions you don't want fleet-wide
- Hardware-specific tool paths

## No Override?

If `<node-name>.override.json` doesn't exist, `mirror-config.sh` uses `base.settings.json` unchanged. Most nodes don't need overrides.