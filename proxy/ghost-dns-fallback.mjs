import dns from 'node:dns';
import { syncBuiltinESMExports } from 'node:module';
import { isIP } from 'node:net';

export function createGhostLookup({
  primary = dns.lookup.bind(dns), resolveRecords, now = Date.now,
} = {}) {
  const resolver = new dns.promises.Resolver({ timeout: 2000, tries: 1 });
  resolver.setServers(['1.1.1.1', '1.0.0.1']);
  const queryRecords = resolveRecords ?? ((host, family) => family === 6
    ? resolver.resolve6(host, { ttl: true }) : resolver.resolve4(host, { ttl: true }));
  const cache = new Map();
  const pending = new Map();
  const missingCodes = new Set(['ENOTFOUND', 'ENODATA', 'EAI_NODATA', 'EAI_NONAME', 'EAI_AGAIN']);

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
          if (typeof address !== 'string' || isIP(address) !== result.value.family) return [];
          const ttl = typeof record?.ttl === 'number' && Number.isFinite(record.ttl) && record.ttl >= 0 ? record.ttl : 0;
          return [{ address, family: result.value.family, ttl }];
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
        const ordered = opts?.order === 'ipv6first'
          ? [...entries].sort((a, b) => b.family - a.family) : entries;
        if (all) cb(null, ordered);
        else cb(null, ordered[0].address, ordered[0].family);
      }, () => cb(originalError));
    };
    return opts === undefined ? primary(hostname, onPrimary) : primary(hostname, opts, onPrimary);
  };
}

export function installGhostDnsFallback(options = {}) {
  const original = dns.lookup;
  const lookup = createGhostLookup({ ...options, primary: options.primary ?? original.bind(dns) });
  dns.lookup = lookup;
  syncBuiltinESMExports();
  return () => {
    if (dns.lookup === lookup) {
      dns.lookup = original;
      syncBuiltinESMExports();
    }
  };
}
