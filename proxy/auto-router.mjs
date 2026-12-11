#!/usr/bin/env node
// Loopback-only OpenAI Chat Completions router for Cursor -> GhostCLI.
// API keys are forwarded from Cursor and never persisted or logged.

import http from 'node:http';
import { Readable } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { Transform } from 'node:stream';
import { pathToFileURL } from 'node:url';

export const MODELS = Object.freeze({
  'ghost-auto': { name: 'Ghost Auto', route: 'auto' },
  'ghost-astra': { name: 'Ghost GPT-6 Astra', route: 'gpt-6-astra' },
  'ghost-opus': { name: 'Ghost Claude Opus 5.5', route: 'claude-opus-5-5' },
  'ghost-sonnet': { name: 'Ghost Claude Sonnet 5', route: 'claude-sonnet-5' },
  'ghost-fable': { name: 'Ghost Claude Fable 5.2', route: 'claude-fable-5.2' },
  'ghost-glm': { name: 'Ghost GLM 5.3', route: 'z-ai/glm-5.3' },
  'ghost-glm-flash': { name: 'Ghost GLM 5.3 Flash', route: 'z-ai/glm-5.3-flash' },
  'ghost-sonnet-5-5': { name: 'Ghost Claude Sonnet 5.5', route: 'claude-sonnet-5-5' },
  'ghost-mimo': { name: 'Ghost MiMo V2.6 Pro', route: 'XiaomiMiMo/MiMo-V2.6-Pro' },
  'ghost-deepseek': { name: 'Ghost DeepSeek V4.1 Flash', route: 'deepseek-ai/DeepSeek-V4.1-Flash-1017' },
  'ghost-hy4': { name: 'Ghost Tencent Hy4 Preview', route: 'tencent/Hy4-preview' },
});

const HOP_HEADERS = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade', 'host', 'content-length', 'proxy-connection',
]);
const MAX_REQUEST_BYTES = 32 * 1024 * 1024;

function sendJson(res, status, payload, extraHeaders = {}) {
  if (res.headersSent) return res.destroy();
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_REQUEST_BYTES) {
      const error = new Error('Request body is too large');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function textFromContent(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((part) => {
    if (typeof part === 'string') return part;
    if (part?.type === 'text' && typeof part.text === 'string') return part.text;
    return '';
  }).join('\n');
}

function latestUserText(messages = []) {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.role === 'user') return textFromContent(messages[i].content);
  }
  return '';
}

function approximateInputTokens(messages = []) {
  // Rough English/code estimate; deliberately counts all messages so large
  // repository context is sent to a model with a 1M-token window.
  return Math.ceil(messages.reduce((total, message) => {
    const content = typeof message?.content === 'string'
      ? message.content
      : textFromContent(message?.content);
    return total + content.length;
  }, 0) / 4);
}

export function chooseModel(messages = []) {
  const userText = latestUserText(messages).toLowerCase();
  const estimatedTokens = approximateInputTokens(messages);

  // Only use Astra/GLM for very large inputs. Astra is the safer default for
  // long-context work based on the user's successful Cursor test; GLM remains
  // manually selectable because its reliability has been inconsistent.
  if (estimatedTokens >= 180_000) {
    return { id: 'gpt-6-astra', reason: 'large-context' };
  }

  // Prefer a lighter Claude model for small, direct requests. This is a
  // heuristic, not a benchmark claim about latency or quality.
  const simple = /\b(explain|what does|where is|find|rename|format|typo|small change|quick question|summari[sz]e)\b/.test(userText);
  const complexity = /\b(architecture|architect|design|trade-?off|root cause|security|review|reasoning|multi-?step|refactor|migration|performance|race condition|production incident)\b/.test(userText);
  const coding = /\b(implement|build|fix|debug|test|write|change|add|remove|refactor|code|function|script|feature|bug)\b/.test(userText);

  if (complexity) return { id: 'claude-opus-5-5', reason: 'complex-reasoning' };
  if (simple) return { id: 'claude-sonnet-5', reason: 'small-direct-task' };
  // Astra is the general coding default: 1M context and end-to-end Cursor
  // success were observed in this setup. Unknown requests also land here.
  return { id: 'gpt-6-astra', reason: coding ? 'coding-task' : 'general-default' };
}

function upstreamHeaders(incoming) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming)) {
    if (HOP_HEADERS.has(name) || value === undefined) continue;
    headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  headers.set('accept-encoding', 'identity');
  headers.delete('x-ghost-auto-model');
  return headers;
}

function responseHeaders(upstream, selectedModel) {
  const headers = {};
  for (const [name, value] of upstream.headers) {
    if (HOP_HEADERS.has(name) || name === 'content-encoding') continue;
    headers[name] = value;
  }
  headers['cache-control'] = 'no-store';
  headers['x-ghost-auto-model'] = selectedModel;
  return headers;
}

function rewriteResponseModel(payload, actualModel, requestedModel) {
  if (payload && typeof payload === 'object' && payload.model === actualModel) {
    payload.model = requestedModel;
  }
  return payload;
}

class SseModelRewrite extends Transform {
  constructor(actualModel, requestedModel) {
    super();
    this.actualModel = actualModel;
    this.requestedModel = requestedModel;
    this.decoder = new StringDecoder('utf8');
    this.pending = '';
  }

  _transform(chunk, _encoding, callback) {
    this.pending += this.decoder.write(chunk);
    let start = 0;
    let position;
    while ((position = this.pending.indexOf('\n', start)) !== -1) {
      const line = this.pending.slice(start, position + 1);
      start = position + 1;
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
      if (payload.model === this.actualModel) payload.model = this.requestedModel;
      return `${match[1]}${JSON.stringify(payload)}${match[3] ?? ''}`;
    } catch {
      return line;
    }
  }
}

export function createRouterServer({
  upstreamUrl = 'https://ghostcli.cloud',
  fetchImpl = fetch,
  logger = () => {},
} = {}) {
  const origin = new URL(upstreamUrl);
  if (origin.protocol !== 'https:' && origin.protocol !== 'http:') {
    throw new Error('Upstream must use HTTP or HTTPS');
  }
  const upstreamBase = origin.pathname.replace(/\/(?:v1)?\/?$/, '');

  return http.createServer(async (req, res) => {
    const started = Date.now();
    const controller = new AbortController();
    res.on('close', () => controller.abort());
    try {
      const host = String(req.headers.host || '');
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host)) {
        sendJson(res, 400, { error: { message: 'Invalid Host header', type: 'invalid_request_error' } });
        return;
      }
      const localUrl = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'GET' && localUrl.pathname === '/healthz') {
        sendJson(res, 200, { ok: true, service: 'ghost-auto-router' });
        return;
      }
      if (req.method === 'GET' && localUrl.pathname === '/v1/models') {
        sendJson(res, 200, {
          object: 'list',
          data: Object.entries(MODELS).map(([id, model]) => ({ id, object: 'model', owned_by: 'ghostcli', name: model.name })),
        });
        return;
      }
      if (req.method !== 'POST' || localUrl.pathname !== '/v1/chat/completions') {
        sendJson(res, 404, { error: { message: 'Unsupported route', type: 'not_found_error' } });
        return;
      }

      let payload;
      try {
        payload = JSON.parse((await readBody(req)).toString('utf8'));
      } catch (error) {
        if (error.status) throw error;
        sendJson(res, 400, { error: { message: 'Expected a JSON request body', type: 'invalid_request_error' } });
        return;
      }
      const requestedModel = payload?.model;
      if (!Array.isArray(payload?.messages)) {
        sendJson(res, 400, { error: { message: 'messages must be an array', type: 'invalid_request_error' } });
        return;
      }
      const definition = typeof requestedModel === 'string' && Object.prototype.hasOwnProperty.call(MODELS, requestedModel)
        ? MODELS[requestedModel] : undefined;
      if (!definition) {
        sendJson(res, 400, { error: { message: `Unknown model alias: ${String(requestedModel)}`, type: 'invalid_request_error' } });
        return;
      }
      if (!req.headers.authorization && !req.headers['x-api-key']) {
        sendJson(res, 401, { error: { message: 'Cursor must send the GhostCLI API key in its OpenAI API key setting', type: 'authentication_error' } });
        return;
      }

      let selection;
      if (definition.route === 'auto') selection = chooseModel(payload.messages);
      else selection = { id: definition.route, reason: 'manual-model' };
      payload.model = selection.id;

      const target = new URL(origin);
      target.pathname = `${upstreamBase}/v1/chat/completions`;
      target.search = localUrl.search;
      const headers = upstreamHeaders(req.headers);
      headers.set('content-type', 'application/json');

      const upstream = await fetchImpl(target, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(120000)]),
        redirect: 'manual',
      });
      const outgoing = responseHeaders(upstream, selection.id);
      const contentType = upstream.headers.get('content-type') || '';
      if (contentType.includes('text/event-stream') && upstream.body) {
        res.writeHead(upstream.status, outgoing);
        const stream = Readable.fromWeb(upstream.body).pipe(new SseModelRewrite(selection.id, requestedModel));
        let streamedBytes = 0;
        for await (const chunk of stream) {
          streamedBytes += chunk.length;
          if (streamedBytes > MAX_REQUEST_BYTES) {
            try { controller.abort(); } catch {}
            break;
          }
          if (!res.write(chunk)) {
            await new Promise((resolve) => {
              const done = () => { res.off('drain', done); res.off('close', done); resolve(); };
              res.once('drain', done);
              res.once('close', done);
            });
            if (res.destroyed || res.writableEnded) break;
          }
        }
        res.end();
        logger({ model: selection.id, reason: selection.reason, status: upstream.status, durationMs: Date.now() - started });
        return;
      }

      const declaredLength = Number(upstream.headers.get('content-length') || 0);
      if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_BYTES) {
        sendJson(res, 413, { error: { message: 'Upstream response is too large', type: 'gateway_error' } });
        return;
      }
      const raw = Buffer.from(await upstream.arrayBuffer());
      if (raw.length > MAX_REQUEST_BYTES) {
        sendJson(res, 413, { error: { message: 'Upstream response is too large', type: 'gateway_error' } });
        return;
      }
      if (contentType.includes('json')) {
        try {
          const responsePayload = JSON.parse(raw.toString('utf8'));
          rewriteResponseModel(responsePayload, selection.id, requestedModel);
          outgoing['content-type'] = 'application/json; charset=utf-8';
          res.writeHead(upstream.status, outgoing);
          res.end(JSON.stringify(responsePayload));
          return;
        } catch {
          // Preserve non-JSON provider errors unchanged below.
        }
      }
      res.writeHead(upstream.status, outgoing);
      res.end(raw);
      logger({ model: selection.id, reason: selection.reason, status: upstream.status, durationMs: Date.now() - started });
    } catch (error) {
      if (error.name === 'AbortError') return;
      sendJson(res, error.status || 502, {
        error: { message: error.status ? error.message : 'GhostCLI router could not reach its upstream', type: 'gateway_error' },
      });
      logger({ status: error.status || 502, durationMs: Date.now() - started, error: error.status ? error.message : error.name });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = '127.0.0.1';
  const port = Number(process.env.GHOST_AUTO_PORT || 8790);
  const upstreamUrl = process.env.GHOST_AUTO_UPSTREAM_URL || 'https://ghostcli.cloud';
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid GHOST_AUTO_PORT');
  const server = createRouterServer({
    upstreamUrl,
    logger: (entry) => process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`),
  });
  server.listen(port, host, () => process.stdout.write(`Ghost Auto listening on http://${host}:${port}\n`));
}
