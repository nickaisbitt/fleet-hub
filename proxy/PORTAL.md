# Fleet Portal — Operational Runbook

The Fleet Portal is a unified dashboard that aggregates all fleet management interfaces into a single tabbed browser window. It runs as a lightweight Node.js HTTP server on port 80 (by default) and embeds backend services via iframes.

## Service Management

### Start

```bash
# Default: binds to 127.0.0.1:80 (requires sudo for privileged port)
sudo node /Users/nickaisbitt/Projects/FLEET\ HUB/proxy/fleet-portal.mjs

# Alternative port (no sudo required)
FLEET_PORTAL_PORT=8080 node /Users/nickaisbitt/Projects/FLEET\ HUB/proxy/fleet-portal.mjs

# Background with logging
sudo nohup node /Users/nickaisbitt/Projects/FLEET\ HUB/proxy/fleet-portal.mjs > /tmp/fleet-portal.log 2>&1 &
```

### Stop

```bash
# Find and kill the portal process
pkill -f 'fleet-portal.mjs'

# Or by port
lsof -ti :80 | xargs kill
```

### Restart

```bash
pkill -f 'fleet-portal.mjs'; sleep 1
sudo nohup node /Users/nickaisbitt/Projects/FLEET\ HUB/proxy/fleet-portal.mjs > /tmp/fleet-portal.log 2>&1 &
```

After editing `fleet-portal.html`, a restart is required because the HTML is read once at startup for performance.

## Log Inspection

Logs go to stdout/stderr. When running in background mode, they are captured to `/tmp/fleet-portal.log`.

```bash
# Live tail
tail -f /tmp/fleet-portal.log

# Recent errors
grep -i error /tmp/fleet-portal.log | tail -20

# Check if the server started successfully
grep 'listening' /tmp/fleet-portal.log
```

If running under launchd or systemd, check logs via the respective system (`log show --predicate 'process == "node"'` on macOS, `journalctl -u fleet-portal` on Linux).

## Health Check Endpoints

### Portal itself

```bash
curl http://127.0.0.1/healthz
# Expected: {"ok":true,"service":"fleet-portal"}
```

### Backend services (checked by the portal UI every 15 seconds)

| Service | Endpoint | Port | Notes |
|---------|----------|------|-------|
| fleetd | `http://127.0.0.1:8320/` | 8320 | Fleet status dashboard |
| cliproxy | `http://127.0.0.1:8317/management.html` | 8317 | CLI proxy management UI |
| desktop-proxy | `http://127.0.0.1:8789/v1/models` | 8789 | Anthropic API adapter; 401 = alive |
| auto-router | `http://127.0.0.1:8790/healthz` | 8790 | OpenAI router for Cursor |

The portal's status strip shows real-time LED indicators for each service. A 401 response from desktop-proxy is treated as healthy (the service is up but requires auth).

## Common Failure Scenarios and Recovery

### Portal won't start: EACCES on port 80

Port 80 is privileged. Either use `sudo` or set `FLEET_PORTAL_PORT=8080` and adjust your pf redirect accordingly.

### Portal starts but shows blank page

1. Verify the HTML file exists: `ls -la /Users/nickaisbitt/Projects/FLEET\ HUB/proxy/fleet-portal.html`
2. Check for syntax errors in the HTML by opening it directly in a browser: `open /Users/nickaisbitt/Projects/FLEET\ HUB/proxy/fleet-portal.html`
3. Restart the service after any HTML edits (HTML is cached at startup).

### All backend LEDs show red

The backends are independent processes. The portal only embeds them; it does not start them. Start each backend separately:

```bash
node /Users/nickaisbitt/Projects/FLEET\ HUB/proxy/server.mjs        # :18765
node /Users/nickaisbitt/Projects/FLEET\ HUB/proxy/desktop-proxy.mjs # :8789
node /Users/nickaisbitt/Projects/FLEET\ HUB/proxy/auto-router.mjs   # :8790
```

Note: fleetd (:8320) and cliproxy (:8317) are separate services not in this repo.

### Iframe shows "refused to connect"

Check the Content-Security-Policy header. The `frame-src http://127.0.0.1:*` directive must include the backend's port. If you added a new backend on a non-standard port, verify it matches.

### Health checks timeout intermittently

The health check uses a 3-second timeout (`AbortSignal.timeout(3000)`). If a backend is slow to respond under load, increase the timeout in `fleet-portal.html` by editing the `checkHealth()` function.

## How to Add a New Tab/Backend

1. **Add the iframe** in `fleet-portal.html` inside the `.frames` div:
   ```html
   <iframe class="frame" id="frame-newtab" src="about:blank"
           sandbox="allow-scripts allow-same-origin allow-forms"></iframe>
   ```
   Use `about:blank` as initial src if the backend is slow; set the real URL lazily in JS.

2. **Add the tab button** in the `.tabs` nav:
   ```html
   <button class="tab" role="tab" aria-selected="false"
           aria-controls="frame-newtab" id="tab-newtab"
           data-target="newtab" tabindex="-1">
     New Tab<span class="badge checking" id="badge-newtab"></span>
   </button>
   ```

3. **Add health check entry** in the `services` array in the `<script>` block:
   ```js
   { id: 'newsvc', url: 'http://127.0.0.1:PORT/', badge: 'badge-newtab', led: 'led-newsvc' },
   ```

4. **Add status strip LED** in the `.status-strip` div:
   ```html
   <div class="svc"><span class="led checking" id="led-newsvc"></span>newsvc :PORT</div>
   ```

5. **Restart** the portal service to pick up changes.

## How to Update the Portal HTML/JS

1. Edit `/Users/nickaisbitt/Projects/FLEET HUB/proxy/fleet-portal.html`.
2. Test locally by opening the file directly in a browser (`open fleet-portal.html`) to catch syntax errors. Note: iframes will not work in file:// mode; only the layout/CSS can be verified this way.
3. Restart the portal service: `pkill -f 'fleet-portal.mjs'; sleep 1; sudo nohup node /Users/nickaisbitt/Projects/FLEET\ HUB/proxy/fleet-portal.mjs > /tmp/fleet-portal.log 2>&1 &`
4. Hard-refresh the browser (Cmd+Shift+R) to bypass cache, even though `Cache-Control: no-store` is set.

### Design constraints to preserve

- Keep everything in one file (no external CSS/JS/font imports).
- Maintain the CSP header; do not add `unsafe-eval` or wildcard sources.
- Keep iframe sandbox attributes; do not remove `allow-scripts` restrictions without understanding the security implications.
- Bind to 127.0.0.1 only; never change to 0.0.0.0 without explicit security review.