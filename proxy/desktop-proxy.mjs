#!/usr/bin/env node
// Local, dependency-free Anthropic API adapter for Claude Desktop + GhostCLI.
// Credentials are supplied by the Desktop request and are never persisted.

import http from 'node:http';
import { Readable, Transform } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { pathToFileURL } from 'node:url';

import { installGhostDnsFallback } from './ghost-dns-fallback.mjs';
export const ALIASES = Object.freeze({
  'z-ai/glm-5.3': { id: 'claude-a1b2c3', display_name: 'GLM 5.3 (GhostCLI)' },
  'gpt-6-astra': { id: 'claude-d4e5f6', display_name: 'GPT-6 Astra (GhostCLI)' },
  'glm-5.3-flash': { id: 'claude-g7h8i9', display_name: 'GLM 5.3 Flash (GhostCLI)' },
});

function aliasForOriginal(original) {
  if (typeof original !== 'string') return null;
  const suffix = original.endsWith('[1m]') ? '[1m]' : '';
  const base = suffix ? original.slice(0, -suffix.length) : original;
  const alias = Object.prototype.hasOwnProperty.call(ALIASES, base) ? ALIASES[base] : undefined;
  return alias ? { id: `${alias.id}${suffix}`, display_name: `${alias.display_name}${suffix ? ' [1M]' : ''}` } : null;
}

function originalForAlias(alias) {
  if (typeof alias !== 'string') return null;
  const suffix = alias.endsWith('[1m]') ? '[1m]' : '';
  const base = suffix ? alias.slice(0, -suffix.length) : alias;
  for (const [original, entry] of Object.entries(ALIASES)) {
    if (entry.id === base) return `${original}${suffix}`;
  }
  return null;
}
const HOP_HEADERS = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade', 'host', 'content-length', 'proxy-connection',
]);
const MAX_REQUEST_BYTES = 32 * 1024 * 1024;

function sendJson(res, status, payload) {
  if (res.headersSent) return res.destroy();
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(payload));
}

function upstreamHeaders(incoming) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming)) {
    if (HOP_HEADERS.has(name) || value === undefined) continue;
    headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  // Keep the upstream response uncompressed; Node fetch otherwise decompresses
  // without updating Content-Encoding/Length in the response headers.
  headers.set('accept-encoding', 'identity');
  return headers;
}

function responseHeaders(upstream) {
  const headers = {};
  for (const [name, value] of upstream.headers) {
    if (HOP_HEADERS.has(name) || name === 'content-encoding') continue;
    headers[name] = value;
  }
  headers['cache-control'] = 'no-store';
  return headers;
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_REQUEST_BYTES) {
      const err = new Error('Request body is too large');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function rewriteTopLevelModel(value, from, to) {
  if (value && typeof value === 'object' && !Array.isArray(value) && sameModelFamily(value.model, from)) {
    value.model = to;
  }
  return value;
}

function rewriteSseMessageModel(value, from, to) {
  if (value?.message && typeof value.message === 'object' && sameModelFamily(value.message.model, from)) {
    value.message.model = to;
  }
  return value;
}

function sameModelFamily(candidate, requested) {
  if (typeof candidate !== 'string' || typeof requested !== 'string') return false;
  const base = (id) => id.endsWith('[1m]') ? id.slice(0, -4) : id;
  return base(candidate) === base(requested);
}

class SseModelRewrite extends Transform {
  constructor(from, to) {
    super();
    this.from = from;
    this.to = to;
    this.decoder = new StringDecoder('utf8');
    this.pending = '';
  }

  _transform(chunk, _encoding, callback) {
    this.pending += this.decoder.write(chunk);
    let start = 0;
    let pos;
    while ((pos = this.pending.indexOf('\n', start)) !== -1) {
      const line = this.pending.slice(start, pos + 1);
      start = pos + 1;
      if (!this.push(this.rewriteLine(line))) {
        this.pending = this.pending.slice(start);
        this.once('drain', () => callback());
        return;
      }
    }
    this.pending = this.pending.slice(start);
    callback();
  }

  _flush(callback) {
    this.pending += this.decoder.end();
    if (this.pending) this.push(this.rewriteLine(this.pending));
    callback();
  }

  rewriteLine(line) {
    const match = /^(data:\s*)(.*?)(\r?\n)?$/.exec(line);
    if (!match || match[2] === '[DONE]') return line;
    try {
      const payload = JSON.parse(match[2]);
      rewriteSseMessageModel(payload, this.from, this.to);
      return `${match[1]}${JSON.stringify(payload)}${match[3] ?? ''}`;
    } catch {
      return line;
    }
  }
}

function rewriteCatalog(payload) {
  if (!payload || !Array.isArray(payload.data)) return payload;
  payload.data = payload.data.map((model) => {
    const alias = aliasForOriginal(model?.id);
    return alias ? { ...model, id: alias.id, display_name: alias.display_name } : model;
  });
  return payload;
}

function normalizePath(pathname) {
  if (pathname === '/models' || pathname.startsWith('/models/')) return `/v1${pathname}`;
  if (pathname === '/messages' || pathname.startsWith('/messages/')) return `/v1${pathname}`;
  return pathname;
}

export function createProxyServer({ upstreamUrl = 'https://ghostcli.cloud', fetchImpl = fetch } = {}) {
  const origin = new URL(upstreamUrl);
  if (origin.protocol !== 'https:' && origin.protocol !== 'http:') {
    throw new Error('Upstream must use HTTP or HTTPS');
  }
  // A base ending /v1 works as well as a bare origin.
  const upstreamBase = origin.pathname.replace(/\/(?:v1)?\/?$/, '');

  return http.createServer(async (req, res) => {
    const controller = new AbortController();
    res.on('close', () => controller.abort());
    try {
      const host = String(req.headers.host || '');
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host)) {
        sendJson(res, 400, { error: { type: 'invalid_request_error', message: 'Invalid Host header' } });
        return;
      }
      const localUrl = new URL(req.url, 'http://127.0.0.1');
      let path = normalizePath(localUrl.pathname);
      const isCatalog = req.method === 'GET' && path === '/v1/models';
      let modelPath = null;
      if (req.method === 'GET' && path.startsWith('/v1/models/')) {
        try { modelPath = decodeURIComponent(path.slice('/v1/models/'.length)); }
        catch { sendJson(res, 400, { error: { type: 'invalid_request_error', message: 'Malformed model path' } }); return; }
      }
      const modelPathAlias = modelPath && originalForAlias(modelPath);
      if (modelPathAlias) path = `/v1/models/${encodeURIComponent(modelPathAlias)}`;
      const isMessage = req.method === 'POST' && (path === '/v1/messages' || path === '/v1/messages/count_tokens');
      if (!path.startsWith('/v1/')) {
        sendJson(res, 404, { error: { type: 'not_found_error', message: 'Unsupported route' } });
        return;
      }

      const target = new URL(origin);
      target.pathname = `${upstreamBase}${path}`;
      target.search = localUrl.search;
      const headers = upstreamHeaders(req.headers);
      let body;
      let requestedAlias;
      let actualModel;
      if (isMessage) {
        let payload;
        try {
          payload = JSON.parse((await readBody(req)).toString('utf8'));
        } catch (err) {
          if (err.status) throw err;
          sendJson(res, 400, { error: { type: 'invalid_request_error', message: 'Expected a JSON request body' } });
          return;
        }
        if (typeof payload?.model === 'string' && originalForAlias(payload.model)) {
          requestedAlias = payload.model;
          actualModel = originalForAlias(requestedAlias);
          payload.model = actualModel;
        }
        body = JSON.stringify(payload);
        headers.set('content-type', 'application/json');
      } else if (req.method !== 'GET' && req.method !== 'HEAD') {
        body = await readBody(req);
      }

      const upstream = await fetchImpl(target, {
        method: req.method,
        headers,
        body,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(120000)]),
        redirect: 'manual',
      });
      const outgoing = responseHeaders(upstream);
      const contentType = upstream.headers.get('content-type') || '';

      if (isCatalog && upstream.ok && contentType.includes('json')) {
        const payload = rewriteCatalog(await upstream.json());
        outgoing['content-type'] = 'application/json; charset=utf-8';
        res.writeHead(upstream.status, outgoing);
        res.end(JSON.stringify(payload));
        return;
      }

      if (modelPathAlias && upstream.ok && contentType.includes('json')) {
        const payload = await upstream.json();
        if (payload?.id === modelPathAlias) {
          payload.id = modelPath;
          payload.display_name = aliasForOriginal(modelPathAlias).display_name;
        }
        outgoing['content-type'] = 'application/json; charset=utf-8';
        res.writeHead(upstream.status, outgoing);
        res.end(JSON.stringify(payload));
        return;
      }

      if (requestedAlias && upstream.ok && contentType.includes('json')) {
        const payload = rewriteTopLevelModel(await upstream.json(), actualModel, requestedAlias);
        outgoing['content-type'] = 'application/json; charset=utf-8';
        res.writeHead(upstream.status, outgoing);
        res.end(JSON.stringify(payload));
        return;
      }

      res.writeHead(upstream.status, outgoing);
      if (!upstream.body) return res.end();
      const stream = Readable.fromWeb(upstream.body);
      stream.on('error', () => res.destroy());
      if (requestedAlias && upstream.ok && contentType.includes('text/event-stream')) {
        stream.pipe(new SseModelRewrite(actualModel, requestedAlias)).pipe(res);
      } else {
        stream.pipe(res);
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      // Do not log exceptions: upstream errors may embed request URLs or tokens.
      sendJson(res, err.status ?? 502, {
        error: { type: 'api_error', message: err.status ? err.message : 'Upstream request failed' },
      });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.GHOSTCLI_PROXY_PORT || 8789);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid GHOSTCLI_PROXY_PORT');
  const upstreamUrl = process.env.GHOSTCLI_UPSTREAM_URL ?? 'https://ghostcli.cloud';
  const upstream = new URL(upstreamUrl);
  if (upstream.protocol === 'https:' && upstream.hostname === 'ghostcli.cloud') installGhostDnsFallback();
  const server = createProxyServer({ upstreamUrl });
  server.listen(port, '127.0.0.1', () => {
    // No credentials or request data appear in this status line.
    process.stdout.write(`GhostCLI Desktop proxy listening on http://127.0.0.1:${port}\n`);
  });
}
