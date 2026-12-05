/**
 * Tests for proxy/server.mjs — GhostCLI reverse proxy
 *
 * Run: node --test tests/proxy/server.test.mjs
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import { URL } from 'node:url';

// ---------------------------------------------------------------------------
// rewriteModels — pure-function tests (extracted from server.mjs)
// ---------------------------------------------------------------------------
function rewriteModels(body) {
  try {
		const parsed = JSON.parse(body);
		if (!parsed.data || !Array.isArray(parsed.data)) return body;
		const aliases = [];
		for (const model of parsed.data) {
			const id = model.id || '';
			if (!id.startsWith('claude-') && !id.startsWith('anthropic/')) {
				const aliasId = `claude-${id.replace(/^[^\/]+\//, '')}`;
				const alias = { ...model, id: aliasId };
				if (alias.display_name) alias.display_name = `${alias.display_name} (alias)`;
				aliases.push(alias);
			}
		}
		parsed.data = [...parsed.data, ...aliases];
		if (parsed.last_id && aliases.length > 0) {
			parsed.last_id = aliases[aliases.length - 1].id;
		}
		return JSON.stringify(parsed);
  } catch {
		return body;
  }
}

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
		assert.strictEqual(output.data[1].id, 'claude/gpt-4');
		assert.strictEqual(output.data[1].display_name, 'GPT-4 (alias)');
		assert.strictEqual(output.last_id, 'claude/gpt-4');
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
		assert.strictEqual(rewriteModels(JSON.stringify({ foo: 'bar' })), JSON.stringify({ foo: 'bar' }));
  });
});

// ---------------------------------------------------------------------------
// HTTP proxy integration test
// ---------------------------------------------------------------------------
describe('proxy server', () => {
  let upstreamServer;
  let proxyServer;
  let upstreamPort;

  it('starts a mock upstream', (done) => {
		upstreamPort = 19999;
		upstreamServer = http.createServer((req, res) => {
			if (req.url === '/v1/models') {
				res.writeHead(200, { 'content-type': 'application/json' });
				res.end(JSON.stringify({
					data: [{ id: 'openai/gpt-4', display_name: 'GPT-4' }],
					last_id: 'openai/gpt-4',
				}));
			} else {
				res.writeHead(404);
				res.end('not found');
			}
		});
		upstreamServer.listen(0, '127.0.0.1', () => {
			const addr = upstreamServer.address();
			upstreamPort = addr.port;
			done();
		});
  });

  it('proxies /v1/models and rewrites model aliases', async () => {
		// Start proxy on a random port
		const TARGET = `http://127.0.0.1:${upstreamPort}`;

		proxyServer = http.createServer((req, res) => {
			const target = new URL(req.url, TARGET);
			const options = {
				hostname: target.hostname,
				port: target.port,
				path: target.pathname + target.search,
				method: req.method,
				headers: { ...req.headers, host: target.hostname },
			};

			const proxyReq = https.request(options, (proxyRes) => {
				const chunks = [];
				proxyRes.on('data', (chunk) => chunks.push(chunk));
				proxyRes.on('end', () => {
					let body = Buffer.concat(chunks).toString();
					const headers = { ...proxyRes.headers };
					if (req.url === '/v1/models' || req.url === '/v1/models/') {
						body = rewriteModels(body);
						delete headers['content-length'];
					}
					res.writeHead(proxyRes.statusCode, headers);
					res.end(body);
				});
			});

			proxyReq.on('error', (err) => {
				res.writeHead(502);
				res.end(JSON.stringify({ error: err.message }));
			});

			req.pipe(proxyReq);
		});

		await new Promise((resolve) => proxyServer.listen(0, '127.0.0.1', resolve));
		const actualPort = proxyServer.address().port;

		// Make request
		const resp = await fetch(`http://127.0.0.1:${actualPort}/v1/models`);
		const data = await resp.json();

		// Should have original + alias
		assert.strictEqual(data.data.length, 2);
		assert.strictEqual(data.data[0].id, 'openai/gpt-4');
		assert.strictEqual(data.data[1].id, 'claude/gpt-4');
		assert.strictEqual(data.data[1].display_name, 'GPT-4 (alias)');
  });

  it('tears down servers', (done) => {
		upstreamServer.close(() => done());
		if (proxyServer) proxyServer.close();
  });
});
