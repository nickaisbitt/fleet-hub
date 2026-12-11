/**
 * Tests for proxy/server.mjs — GhostCLI reverse proxy
 *
 * Run: node --test tests/proxy/server.test.mjs
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createProxyServer, rewriteModels } from '../../proxy/server.mjs';

describe('rewriteModels', () => {
  it('returns unchanged body when data is not an array', () => {
    const input = JSON.stringify({ data: { id: 'x' } });
    assert.strictEqual(rewriteModels(input), input);
  });

  it('returns unchanged body when data is empty', () => {
    const input = JSON.stringify({ data: [] });
    assert.strictEqual(rewriteModels(input), input);
  });

  it('creates aliases for non-claude models', () => {
    const input = JSON.stringify({
      data: [{ id: 'openai/gpt-4', display_name: 'GPT-4' }],
      last_id: 'openai/gpt-4',
    });
    const output = JSON.parse(rewriteModels(input));
    assert.strictEqual(output.data.length, 2);
    assert.strictEqual(output.data[1].id, 'claude-gpt-4');
    assert.strictEqual(output.data[1].display_name, 'GPT-4 (alias)');
    assert.strictEqual(output.last_id, 'openai/gpt-4');
  });

  it('skips aliasing for models already starting with claude-', () => {
    const input = JSON.stringify({
      data: [{ id: 'claude-opus-5-5', display_name: 'Opus' }],
      last_id: 'claude-opus-5-5',
    });
    const output = JSON.parse(rewriteModels(input));
    assert.strictEqual(output.data.length, 1);
    assert.strictEqual(output.data[0].id, 'claude-opus-5-5');
  });

  it('skips aliasing for models starting with anthropic/', () => {
    const input = JSON.stringify({
      data: [{ id: 'anthropic/claude-3', display_name: 'Claude 3' }],
      last_id: 'anthropic/claude-3',
    });
    const output = JSON.parse(rewriteModels(input));
    assert.strictEqual(output.data.length, 1);
  });

  it('handles malformed JSON gracefully', () => {
    assert.strictEqual(rewriteModels('not json'), 'not json');
  });

  it('handles JSON without data field', () => {
    const body = JSON.stringify({ foo: 'bar' });
    assert.strictEqual(rewriteModels(body), body);
  });

  it('dedupes alias collisions and skips malformed entries', () => {
    const input = JSON.stringify({
      data: [
        { id: 'a/gpt-4' },
        { id: 'b/gpt-4' },
        { id: 42 },
        null,
        { id: 'claude-gpt-4' },
      ],
    });
    const output = JSON.parse(rewriteModels(input));
    const ids = output.data.filter(Boolean).map((m) => m.id);
    assert.strictEqual(ids.filter((id) => id === 'a/gpt-4').length, 1);
    assert.strictEqual(ids.filter((id) => id === 'b/gpt-4').length, 1);
    assert.strictEqual(ids.filter((id) => id === 'claude-gpt-4').length, 2, 'one original + one deduped alias');
    assert.ok(!ids.some((id) => id === 'claude-b/gpt-4'));
  });
});

describe('proxy server (real implementation)', () => {
  let upstreamServer;
  let proxyServer;
  let upstreamPort;
  let proxyPort;

  before(async () => {
    upstreamServer = http.createServer((req, res) => {
      if (req.url.startsWith('/v1/models')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          data: [{ id: 'openai/gpt-4', display_name: 'GPT-4' }],
          last_id: 'openai/gpt-4',
        }));
      } else {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('not found');
      }
    });
    await new Promise((resolve) => upstreamServer.listen(0, '127.0.0.1', resolve));
    upstreamPort = upstreamServer.address().port;

    proxyServer = createProxyServer({ target: `http://127.0.0.1:${upstreamPort}` });
    await new Promise((resolve) => proxyServer.listen(0, '127.0.0.1', resolve));
    proxyPort = proxyServer.address().port;
  });

  after(async () => {
    for (const server of [proxyServer, upstreamServer]) {
      if (!server) continue;
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('proxies /v1/models and rewrites model aliases', async () => {
    const resp = await fetch(`http://127.0.0.1:${proxyPort}/v1/models`);
    assert.strictEqual(resp.status, 200);
    const data = await resp.json();
    assert.strictEqual(data.data.length, 2);
    assert.strictEqual(data.data[0].id, 'openai/gpt-4');
    assert.strictEqual(data.data[1].id, 'claude-gpt-4');
    assert.strictEqual(data.data[1].display_name, 'GPT-4 (alias)');
    assert.strictEqual(data.last_id, 'openai/gpt-4');
  });

  it('rewrites /v1/models even with a query string', async () => {
    const resp = await fetch(`http://127.0.0.1:${proxyPort}/v1/models?limit=5`);
    assert.strictEqual(resp.status, 200);
    const data = await resp.json();
    assert.strictEqual(data.data.length, 2);
  });
});
