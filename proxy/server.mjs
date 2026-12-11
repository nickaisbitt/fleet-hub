import http from 'node:http';
import https from 'node:https';
import { URL } from 'node:url';

const HOP_HEADERS = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'proxy-connection',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
]);

export function rewriteModels(body) {
  try {
    const parsed = JSON.parse(body);
    if (!parsed || !Array.isArray(parsed.data)) return body;
    const aliases = [];
    const seen = new Set();
    for (const model of parsed.data) {
      if (!model || typeof model !== 'object') continue;
      const id = model.id;
      if (typeof id !== 'string' || !id) continue;
      seen.add(id);
      if (id.startsWith('claude-') || id.startsWith('anthropic/')) continue;
      const aliasId = `claude-${id.replace(/^[^/]+\//, '')}`;
      if (seen.has(aliasId)) continue;
      seen.add(aliasId);
      const alias = { ...model, id: aliasId };
      if (alias.display_name) alias.display_name = `${alias.display_name} (alias)`;
      aliases.push(alias);
    }
    if (aliases.length) parsed.data = [...parsed.data, ...aliases];
    return JSON.stringify(parsed);
  } catch {
    return body;
  }
}

export function createProxyServer({ target: rawTarget = process.env.PROXY_TARGET || 'https://ghostcli.cloud' } = {}) {
  const TARGET = new URL(rawTarget);
  if (TARGET.protocol !== 'https:' && TARGET.protocol !== 'http:') {
    throw new Error('PROXY_TARGET must use http or https');
  }
  const transport = TARGET.protocol === 'https:' ? https : http;

  return http.createServer((req, res) => {
    try {
      if (!req.url || !req.url.startsWith('/') || req.url.startsWith('//')) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'Expected an origin-form request path' }));
        return;
      }
      const requestUrl = new URL(req.url, 'http://127.0.0.1');
      const target = new URL(requestUrl.pathname + requestUrl.search, TARGET);
      if (target.origin !== TARGET.origin) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'Cross-origin proxy targets are not allowed' }));
        return;
      }
      const headers = {};
      for (const [name, value] of Object.entries(req.headers)) {
        if (!HOP_HEADERS.has(name.toLowerCase())) headers[name] = value;
      }
      headers.host = TARGET.host;
      delete headers['content-length'];
      const proxyReq = transport.request({
        hostname: TARGET.hostname,
        port: TARGET.port || (TARGET.protocol === 'https:' ? 443 : 80),
        path: target.pathname + target.search,
        method: req.method,
        headers,
      }, (proxyRes) => {
        const isModelsRoute = requestUrl.pathname === '/v1/models' || requestUrl.pathname === '/v1/models/';
        const isJson = String(proxyRes.headers['content-type'] || '').includes('json');
        res.on('close', () => proxyRes.destroy());
        proxyRes.on('error', () => res.destroy());
        if (isModelsRoute && isJson && proxyRes.statusCode >= 200 && proxyRes.statusCode < 300) {
          const chunks = [];
          let ended = false;
          proxyRes.on('data', (chunk) => chunks.push(chunk));
          proxyRes.on('end', () => {
            ended = true;
            const rewritten = rewriteModels(Buffer.concat(chunks).toString('utf8'));
            const outHeaders = { ...proxyRes.headers };
            delete outHeaders['content-length'];
            delete outHeaders['content-encoding'];
            outHeaders['content-type'] = 'application/json; charset=utf-8';
            res.writeHead(proxyRes.statusCode, outHeaders);
            res.end(rewritten);
          });
          proxyRes.on('aborted', () => { if (!ended) res.destroy(); });
          return;
        }
        const outHeaders = { ...proxyRes.headers };
        delete outHeaders['content-length'];
        res.writeHead(proxyRes.statusCode, outHeaders);
        proxyRes.pipe(res);
      });

      proxyReq.setTimeout(120000, () => proxyReq.destroy(new Error('Upstream timeout')));
      proxyReq.on('error', () => {
        if (!res.headersSent) {
          res.writeHead(502, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'Upstream request failed' }));
        } else {
          res.destroy();
        }
      });
      res.on('close', () => {
        if (!proxyReq.destroyed) proxyReq.destroy();
      });
      req.on('error', () => proxyReq.destroy());
      req.pipe(proxyReq);
    } catch {
      if (!res.headersSent) {
        res.writeHead(502, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'Proxy request failed' }));
      } else {
        res.destroy();
      }
    }
  });
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const parsedPort = Number(process.env.PROXY_PORT || '18765');
  if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
    throw new Error('PROXY_PORT must be an integer between 1 and 65535');
  }
  let targetLabel = 'configured upstream';
  try { targetLabel = new URL(process.env.PROXY_TARGET || 'https://ghostcli.cloud').host; } catch {}
  createProxyServer().listen(parsedPort, '127.0.0.1', () => {
    console.log(`Proxy listening on http://127.0.0.1:${parsedPort} -> ${targetLabel}`);
  });
}
