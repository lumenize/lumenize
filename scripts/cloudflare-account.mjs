/**
 * Which Cloudflare account a deployed Worker runs in, and the headers that let a request read its
 * logs and Issues. Production has an account of its own, named Lumenize. Every other Worker,
 * `test-nebula` included, is in the test account.
 *
 * The Worker's name decides, never a flag. Cloudflare answers a query for a Worker that the account
 * does not hold with an empty list, so a flag someone forgot would read as a healthy Worker. An id
 * and a token from different accounts are refused, so the two are always handed over together.
 *
 * A Claude Code cloud session has no `.dev.vars`. There the key is a network secret of the cloud
 * environment: Anthropic's proxy adds it to each request for `api.cloudflare.com` after the request
 * leaves the session, so the session sends no `authorization` header and never holds the key. That
 * key is production's alone, so a cloud session reads only production. Node's `fetch` uses the proxy
 * only when `NODE_USE_ENV_PROXY=1` is set as Node starts, so a run without it is refused here. It
 * would otherwise fail as a name lookup that says nothing of the proxy.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEV_VARS = join(ROOT, '.dev.vars');

/** The Workers in production's account, by name. `nebula` is the `name` in `apps/nebula/wrangler.jsonc`. */
const PRODUCTION_WORKERS = new Set(['nebula']);

/** One value from the root `.dev.vars`. Throws when it is missing or empty. */
function devVar(name) {
  const line = readFileSync(DEV_VARS, 'utf8').split('\n').find((l) => l.startsWith(`${name}=`));
  const value = line?.slice(name.length + 1).trim().replace(/^["']|["']$/g, '');
  if (!value) throw new Error(`${name} is missing from .dev.vars (see .dev.vars.example)`);
  return value;
}

/** Production's account id, as its deploy config names it. */
function deployedAccountId() {
  const id = /"account_id":\s*"([0-9a-f]{32})"/.exec(readFileSync(join(ROOT, 'apps/nebula/wrangler.jsonc'), 'utf8'))?.[1];
  if (!id) throw new Error('apps/nebula/wrangler.jsonc names no account_id');
  return id;
}

/**
 * The account `worker` runs in. `label` says which account was read, for the first line of a
 * report. Spread `headers` into each request, and pass any text that quotes Cloudflare's answer
 * through `redact` before printing it.
 *
 * @param {string} worker — the Worker's name, such as `nebula` or `test-nebula`
 * @returns {{ label: 'production' | 'test', account: string, headers: Record<string, string>, redact: (text: string) => string }}
 */
export function accountOf(worker) {
  const production = PRODUCTION_WORKERS.has(worker);
  const label = production ? 'production' : 'test';
  if (process.env.CLAUDE_CODE_REMOTE === 'true' && !existsSync(DEV_VARS)) {
    if (!production) throw new Error(`a cloud session reads only production's Workers, and ${worker} is in the test account`);
    if (process.env.NODE_USE_ENV_PROXY !== '1') throw new Error('in a cloud session, put NODE_USE_ENV_PROXY=1 in front of this command');
    return { label, account: deployedAccountId(), headers: {}, redact: (text) => text };
  }
  const prefix = production ? 'CLOUDFLARE_LUMENIZE_' : 'CLOUDFLARE_';
  const token = devVar(`${prefix}NOTIFICATIONS_AND_OBSERVABILITY_TOKEN`);
  return {
    label,
    account: devVar(`${prefix}ACCOUNT_ID`),
    headers: { authorization: `Bearer ${token}` },
    redact: (text) => text.replaceAll(token, '[token]'),
  };
}
