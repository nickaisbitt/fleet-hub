import http from 'node:http';
import https from 'node:https';
import { URL } from 'node:url';

const TARGET = process.env.PROXY_TARGET || 'https://ghostcli.cloud';
const PORT = parseInt(process.env.PROXY_PORT || '18765', 10);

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

const server = http.createServer((req, res) => {
  const target = new URL(req.url, TARGET);
  const options = {
    hostname: target.hostname,
    port: target.port || 443,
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

server.listen(PORT, () => {
  console.log(`Proxy listening on http://localhost:${PORT} -> ${TARGET}`);
});
