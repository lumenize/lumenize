/**
 * Which Cloudflare account a deployed Worker runs in, and the token that reads its logs and Issues.
 * Production has an account of its own, named Lumenize. Every other Worker, `test-nebula` included,
 * is in the test account.
 *
 * The Worker's name decides, never a flag. Cloudflare answers a query for a Worker that the account
 * does not hold with an empty list, so a flag someone forgot would read as a healthy Worker. An id
 * and a token from different accounts are refused, so the two are always handed over together.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The Workers in production's account, by name. `nebula` is the `name` in `apps/nebula/wrangler.jsonc`. */
const PRODUCTION_WORKERS = new Set(['nebula']);

/** One value from the root `.dev.vars`. Throws when it is missing or empty. */
function devVar(name) {
  const line = readFileSync(join(ROOT, '.dev.vars'), 'utf8').split('\n').find((l) => l.startsWith(`${name}=`));
  const value = line?.slice(name.length + 1).trim().replace(/^["']|["']$/g, '');
  if (!value) throw new Error(`${name} is missing from .dev.vars (see .dev.vars.example)`);
  return value;
}

/**
 * The account `worker` runs in. Never print the `token`. `label` says which account was read, for
 * the first line of a report.
 *
 * @param {string} worker — the Worker's name, such as `nebula` or `test-nebula`
 * @returns {{ label: 'production' | 'test', account: string, token: string }}
 */
export function accountOf(worker) {
  const production = PRODUCTION_WORKERS.has(worker);
  const prefix = production ? 'CLOUDFLARE_LUMENIZE_' : 'CLOUDFLARE_';
  return {
    label: production ? 'production' : 'test',
    account: devVar(`${prefix}ACCOUNT_ID`),
    token: devVar(`${prefix}NOTIFICATIONS_AND_OBSERVABILITY_TOKEN`),
  };
}
