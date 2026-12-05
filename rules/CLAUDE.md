## Browser Automation

Use open-browser-use as the primary BrowserUse/browser automation tool.

Prefer the `open-browser-use` MCP server for browser tasks. Check `browser_status`
before the first browser action, use the `js` tool for browser automation, and
keep browser state continuous with persistent `globalThis.browser` / `globalThis.tab`
handles.

### Tab discipline (REQUIRED)

- Reuse ONE task tab for the whole task. Before creating any tab, check
  `browser.tabs.current()` and reuse it; only create a new tab when no task tab
  exists or the task genuinely requires a second one.
- Open new tabs as a dedicated tab group (the extension's tab_group_manager
  groups them) so they never mix with the user's existing Chrome tabs. This must
  work regardless of what Chrome windows/tabs are already open.
- NEVER open a new tab per step. Navigate the current task tab with
  `tab.goto(...)` instead of creating tabs.
- Do not open repeated search tabs once a page has an authoritative
  success/cart/result signal.
- For new workflows, create the first task tab directly with the target URL and
  avoid opening `about:blank` as a bootstrap step.
- Use `browser.yieldControl()` / `browser.resumeControl()` for human takeover
  without destroying the current task tab.

If setup appears stale or the server fails to connect, run
`~/.obu/bin/obu verify --agent=claude --browser=chrome --channel=unpacked-dev --extension-id=fblnfcjnjklpgnmfnngcihbcgojnpadj --repair`.

## Terminal tab discipline (desktop app)

The Claude Code desktop app caps the number of Terminal-panel tabs per project,
and every `run_in_terminal` call opens a NEW tab (tabs cannot be closed
programmatically), so tabs must be conserved.

- Prefer the Bash tool for any command whose output you need immediately — it
  consumes no Terminal-panel tabs. Never use `run_in_terminal` for one-off or
  short-lived commands.
- Reserve Terminal tabs (`run_in_terminal` / `open_terminal_tab`) for genuinely
  long-running or interactive processes the user must watch or control: dev
  servers, test watchers, log tails, REPLs.
- Before starting one, call `list_terminal_tabs` first. If a tab is already
  running the same process (e.g. the dev server), read it with `read_terminal`
  instead of starting a duplicate.
- Never open a new tab per step; never open more than one new tab per logical
  task.
- When a long-running process is finished, tell the user to close that tab in
  the Terminal panel (click the × on the tab, or run `exit` in it) to free the
  slot.