// Usage: node scripts/pack-probe.mjs order <host>[,<host>...] | get <packId> | delete <packId> | list
// The test zone's certificate packs (TEST_CERTIFICATE_ZONE_ID), with the token the root .dev.vars
// keeps for it (TEST_CERTIFICATE_API_TOKEN). Prints no secret. An order names the apex plus the
// hosts given, each an rm318 probe host or a live build-box Galaxy's host and its wildcard.
// A delete refuses any pack this probe did not order, by the ids its ledger in the OS temp dir
// records, and any pack that is not an advanced pack: never Universal SSL, whose deletion takes
// the whole zone down.
import { readFileSync, appendFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const LEDGER = join(tmpdir(), 'experiment-abort-neighbor-packs-ordered.txt');
const vars = Object.fromEntries(readFileSync(new URL('../../../.dev.vars', import.meta.url), 'utf8').split('\n')
  .filter((l) => /^[A-Z_]+=/.test(l)).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, '')]; }));
const zone = vars.TEST_CERTIFICATE_ZONE_ID, token = vars.TEST_CERTIFICATE_API_TOKEN;
const base = `https://api.cloudflare.com/client/v4/zones/${zone}/ssl/certificate_packs`;
const call = (path, init = {}) => fetch(`${base}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' } }).then((r) => r.json());
const [cmd, arg] = process.argv.slice(2);
const stamp = () => new Date().toISOString();
const ordered = () => existsSync(LEDGER) ? readFileSync(LEDGER, 'utf8').split('\n').filter(Boolean) : [];
if (cmd === 'order') {
  const hosts = arg.split(',');
  // A probe host, or a live build-box Galaxy's own host and its wildcard (the third trial).
  if (!hosts.every((h) => h.includes('rm318') || /^(\*\.)?buildbox\.test-1208-box[a-z0-9]+\.lumenize-test\.dev$/.test(h))) throw new Error('order: not a probe host');
  const b = await call('/order', { method: 'POST', body: JSON.stringify({ type: 'advanced', hosts: ['lumenize-test.dev', ...hosts], validation_method: 'txt', validity_days: 90, certificate_authority: 'google', cloudflare_branding: false }) });
  if (b.success && b.result?.id) appendFileSync(LEDGER, `${b.result.id}\n`);
  console.log(stamp(), 'order', b.success, b.result?.id, b.result?.status, JSON.stringify(b.errors ?? []));
} else if (cmd === 'get') {
  const b = await call(`/${arg}`); console.log(stamp(), 'get', b.result?.status, JSON.stringify(b.errors ?? []));
} else if (cmd === 'delete') {
  if (!/^[0-9a-f-]{36}$/.test(arg ?? '') || !ordered().includes(arg)) { console.log(stamp(), 'delete REFUSED: not a pack this probe ordered', arg); process.exit(2); }
  const p = (await call(`/${arg}`)).result;
  if (!p || p.type !== 'advanced') { console.log(stamp(), 'delete REFUSED: not an advanced pack', arg, p?.type); process.exit(2); }
  const t0 = stamp(); const b = await call(`/${arg}`, { method: 'DELETE' }); console.log(t0, '→', stamp(), 'delete', b.success, JSON.stringify(b.errors ?? []));
} else if (cmd === 'list') {
  const b = await call('?status=all&per_page=50'); for (const p of b.result ?? []) if ((p.hosts ?? []).some((h) => h.includes('rm318') || h.includes('buildbox.test-1208'))) console.log(p.id, p.type, p.status, p.hosts.join(','));
  console.log('total packs on page:', (b.result ?? []).length, 'pages:', b.result_info?.total_pages);
}
