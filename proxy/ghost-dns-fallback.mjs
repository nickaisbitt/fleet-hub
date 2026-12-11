import dns from 'node:dns';
import { syncBuiltinESMExports } from 'node:module';
import { isIP } from 'node:net';

function isPublicAddress(address) {
  if (isIP(address) === 4) {
    const [a, b] = address.split('.').map(Number);
    return !(a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127) || a >= 224);
  }
  if (isIP(address) === 6) {
    const lower = address.toLowerCase();
    return !(lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb') || lower.startsWith('ff'));
  }
  return false;
}

export function createGhostLookup({
  primary = dns.lookup.bind(dns), resolveRecords, now = Date.now,
} = {}) {
  const resolver = new dns.promises.Resolver({ timeout: 2000, tries: 1 });
  resolver.setServers(['1.1.1.1', '1.0.0.1']);
  const queryRecords = resolveRecords ?? ((host, family) => family === 6
    ? resolver.resolve6(host, { ttl: true }) : resolver.resolve4(host, { ttl: true }));
  const cache = new Map();
  const pending = new Map();
  const missingCodes = new Set(['ENOTFOUND', 'ENODATA', 'EAI_NODATA', 'EAI_NONAME', 'EAI_AGAIN', 'EAI_FAIL']);

  async function publicAnswers(family) {
    const saved = cache.get(family);
    if (saved && saved.expiresAt > now()) return saved.entries;
    if (pending.has(family)) return pending.get(family);
    const task = (async () => {
      const families = family === 4 || family === 6 ? [family] : [4, 6];
      const results = await Promise.allSettled(families.map(async version => ({
        family: version, records: await queryRecords('ghostcli.cloud', version),
      })));
      const valid = results.flatMap(result => result.status === 'fulfilled'
        && Array.isArray(result.value.records) ? result.value.records.flatMap(record => {
          const address = typeof record === 'string' ? record : record?.address;
          if (typeof address !== 'string' || isIP(address) !== result.value.family || !isPublicAddress(address)) return [];
          const ttl = typeof record?.ttl === 'number' && Number.isFinite(record.ttl) && record.ttl >= 0 ? record.ttl : 0;
          return [{ address, family: result.value.family, ttl: ttl > 0 ? ttl : 30 }];
        }) : []);
      if (!valid.length) throw new Error('No valid public DNS answer');
      const entries = valid.map(({ address, family: version }) => ({ address, family: version }));
      const seconds = Math.min(60, ...valid.map(record => record.ttl));
      if (seconds > 0) cache.set(family, { entries, expiresAt: now() + seconds * 1000 });
      return entries;
    })();
    pending.set(family, task);
    try { return await task; } finally { pending.delete(family); }
  }

  return function lookup(hostname, options, callback) {
    const cb = typeof options === 'function' ? options : callback;
    const opts = typeof options === 'function' ? undefined : options;
    if (typeof hostname !== 'string' || hostname.toLowerCase().replace(/\.$/, '') !== 'ghostcli.cloud'
      || typeof cb !== 'function') return primary(hostname, options, callback);
    const onPrimary = (error, address, family) => {
      const all = Boolean(opts && typeof opts === 'object' && opts.all);
      const empty = !error && (all ? Array.isArray(address) && address.length === 0 : !address);
      if ((!error && !empty) || (error && !missingCodes.has(error.code))) {
        cb(error, address, family); return;
      }
      const originalError = error ?? Object.assign(new Error('System DNS returned no address'), { code: 'ENODATA' });
      const requestedFamily = typeof opts === 'number' ? opts : opts?.family ?? 0;
      publicAnswers(requestedFamily).then(entries => {
        const ordered = opts?.verbatim === false
          ? [...entries].sort((a, b) => b.family - a.family) : entries;
        if (all) cb(null, ordered);
        else cb(null, ordered[0].address, ordered[0].family);
      }, () => cb(originalError));
    };
    return opts === undefined ? primary(hostname, onPrimary) : primary(hostname, opts, onPrimary);
  };
}

let fallbackInstalled = false;
export function installGhostDnsFallback(options = {}) {
  if (fallbackInstalled) return () => {};
  fallbackInstalled = true;
  const original = dns.lookup;
  const lookup = createGhostLookup({ ...options, primary: options.primary ?? original.bind(dns) });
  dns.lookup = lookup;
  syncBuiltinESMExports();
  return () => {
    if (dns.lookup === lookup) {
      dns.lookup = original;
      fallbackInstalled = false;
      syncBuiltinESMExports();
    }
  };
}
