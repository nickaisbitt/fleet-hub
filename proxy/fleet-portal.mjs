#!/usr/bin/env node
/**
 * Fleet Hub Portal — lightweight HTTP server for the unified fleet dashboard.
 *
 * DESIGN DECISIONS:
 * - Serves only the portal shell HTML and a /healthz endpoint; iframes reach
 *   backend services directly via 127.0.0.1:port to avoid double-proxying,
 *   reduce latency, and keep this server's attack surface minimal.
 * - Binds to 127.0.0.1 only (never 0.0.0.0) so the portal is not exposed on
 *   the LAN or Tailscale network without an explicit pf redirect. This is a
 *   deliberate security boundary: only localhost or a trusted port-forward
 *   can reach it.
 * - Reads the HTML file once at startup rather than per-request. The portal
 *   shell changes rarely, and this avoids repeated fs syscalls under load.
 *   Restart the service after editing fleet-portal.html to pick up changes.
 * - Uses plain node:http with no framework dependencies. The server does two
 *   things (serve HTML, respond to healthz); adding Express or similar would
 *   increase startup time and dependency audit burden for no benefit.
 *
 * SECURITY:
 * - No user input is interpolated into responses; URL parsing errors return
 *   a generic 400 with no path reflection, preventing header injection.
 * - Cache-Control: no-store on the HTML prevents stale portal shells after
 *   updates when accessed through a browser cache or intermediate proxy.
 * - The /healthz endpoint returns only a static JSON object with no dynamic
 *   data that could leak environment information.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Read HTML once at startup; restart required after edits (see DESIGN above).
const PORTAL_HTML = fs.readFileSync(path.join(__dirname, 'fleet-portal.html'), 'utf8');

// Port defaults to 80 for convenient http://agent access via pf redirect.
// Override with FLEET_PORTAL_PORT env var for development or alternate setups.
const PORT = Number(process.env.FLEET_PORTAL_PORT || '80');
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error('FLEET_PORTAL_PORT must be an integer between 1 and 65535');
}

// Security headers applied to every response. CSP is also in the HTML <meta>
// as a fallback, but HTTP headers take precedence and are enforced before
// parsing begins. X-Content-Type-Options prevents MIME sniffing attacks.
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'SAMEORIGIN',
  'referrer-policy': 'strict-origin-when-cross-origin',
};

const server = http.createServer((req, res) => {
  const started = Date.now();
  let url;
  try {
    url = new URL(req.url, `http://localhost:${PORT}`);
  } catch {
    res.writeHead(400, { 'content-type': 'text/plain', ...SECURITY_HEADERS });
    res.end('Bad Request');
    process.stdout.write(`${new Date().toISOString()} 400 ${req.method} ${req.url} ${Date.now() - started}ms\n`);
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'content-type': 'text/plain', ...SECURITY_HEADERS, allow: 'GET, HEAD' });
    res.end('Method Not Allowed');
    return;
  }

  // Serve the portal shell at root
  if (url.pathname === '/' || url.pathname === '/index.html') {
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      ...SECURITY_HEADERS,
    });
    res.end(req.method === 'HEAD' ? undefined : PORTAL_HTML);
    process.stdout.write(`${new Date().toISOString()} 200 ${req.method} / ${Date.now() - started}ms\n`);
    return;
  }

  // Health endpoint for the portal itself
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'content-type': 'application/json', ...SECURITY_HEADERS });
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ ok: true, service: 'fleet-portal' }));
    return; // no log for healthz — would spam every 15s from browser + external monitors
  }

  // Everything else: 404 (iframes hit backends directly via 127.0.0.1:port)
  res.writeHead(404, { 'content-type': 'text/plain', ...SECURITY_HEADERS });
  res.end('Not found');
  process.stdout.write(`${new Date().toISOString()} 404 ${req.method} ${url.pathname} ${Date.now() - started}ms\n`);
});

server.on('error', (err) => {
  process.stderr.write(`Fleet Portal failed: ${err.message}\n`);
  process.exitCode = 1;
});
server.listen(PORT, '127.0.0.1', () => {
  process.stdout.write(`Fleet Portal listening on http://127.0.0.1:${PORT}\n`);
});