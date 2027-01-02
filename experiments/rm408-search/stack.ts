/**
 * Boots a local stack, claims an app by a real login, builds the page in `app/`, writes every set of
 * entries through ordinary transactions, and stays up for `measure.ts` until it is stopped.
 *
 *   HARNESS_LOCAL=1 RM408_STATE=<a folder outside the repo> npx tsx experiments/rm408-search/stack.ts
 *
 * No model can be called: `--local` leaves out the Workers AI binding, and the token is blanked.
 * What the other script needs, a session among it, goes to `$RM408_STATE/state.json`, never the repo.
 */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { StudioClient } from '@lumenize/nebula/client';
import type { Galaxy } from '@lumenize/nebula';
import { bootDevStack, connectDriver, readDevVar, scopeUrlOf } from '../../apps/nebula/harness/lib/harness';
import { installLocalhostLookup } from '../../apps/nebula/harness/lib/localhost-lookup';
import { ownApp, servedOntologyVersion } from '../../apps/nebula/harness/lib/own-app';
import { buildIsClean } from '../../apps/nebula/src/build-report';
import type { BuildReport } from '../../apps/nebula/src/build-report';
import { makeEntries, SETS } from './entries.mjs';

assert.equal(process.env.HARNESS_TARGET_URL, undefined, 'this experiment runs on a local stack only');
assert.equal(process.env.HARNESS_LOCAL, '1', 'set HARNESS_LOCAL=1, so the boot has no Workers AI binding');
const STATE = process.env.RM408_STATE!;
mkdirSync(STATE, { recursive: true });
installLocalhostLookup();

const NODES: Record<string, string> = Object.fromEntries(
  [...readFileSync(new URL('./app/ontology-index.ts', import.meta.url), 'utf8').matchAll(/'?([\w]+)'?: '([0-9a-f-]{36})'/g)].map((m) => [m[1], m[2]]));
const app = (name: string) => readFileSync(new URL(`./app/${name}`, import.meta.url), 'utf8');

const stack = await bootDevStack({ vars: { WORKERS_AI_TOKEN: 'none' } });
const stop = () => { void stack.cleanup().finally(() => process.exit(0)); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
try {
  console.log('booted');
  const { galaxy, dev, session, studio, devToken } = await ownApp(stack, 'rm408', readDevVar('TEST_TOKEN'));
  const jennifer = await connectDriver(stack, { scope: galaxy, Client: StudioClient, session: studio });
  const ask = <T>(remote: unknown, timeoutMs: number) => jennifer.client.lmz.callAsync('GALAXY', galaxy, remote as never, { timeoutMs }) as Promise<T>;
  const files = {
    'src/ontology/types.d.ts': 'types.d.ts', 'src/ontology/index.ts': 'ontology-index.ts',
    'src/App.vue': 'App.vue', 'src/SearchPlain.vue': 'SearchPlain.vue', 'src/SearchLowered.vue': 'SearchLowered.vue',
  };
  for (const [path, name] of Object.entries(files)) await ask(jennifer.client.ctn<Galaxy>().writeSource(path, app(name)), 30_000);
  const report = await ask<BuildReport>(jennifer.client.ctn<Galaxy>().buildNow(), 240_000);
  assert.ok(buildIsClean(report), `the build should be clean: ${JSON.stringify(report).slice(0, 1500)}`);
  const ontologyVersion = await servedOntologyVersion(stack, dev);
  assert.ok(ontologyVersion);
  jennifer.dispose();
  console.log('built');

  const writer = await connectDriver(stack, { scope: dev, ontologyVersion, session: devToken });
  const ids: Record<string, string[]> = {};
  for (const [name, set] of Object.entries(SETS)) {
    const start = Date.now();
    const all = makeEntries(set);
    ids[name] = all.map(() => crypto.randomUUID());
    for (let i = 0; i < all.length; i += 100) {
      const outcome = await writer.client.resources.transaction(Object.fromEntries(all.slice(i, i + 100).map((value: unknown, j: number) =>
        [ids[name]![i + j]!, { op: 'create', typeName: 'Entry', nodeId: NODES[name]!, value }])) as never);
      assert.equal(outcome.kind, 'committed');
    }
    console.log(`wrote ${all.length} entries of ${name} in ${((Date.now() - start) / 1000).toFixed(1)} s`);
  }
  writer.dispose();
  writeFileSync(resolve(STATE, 'state.json'), JSON.stringify({
    baseUrl: stack.baseUrl, origin: stack.origin, dev, page: scopeUrlOf(stack, dev), ontologyVersion, ids, nodes: NODES, session,
  }), { mode: 0o600 });
  console.log('ready');
  setInterval(() => {}, 1 << 30);
} catch (error) {
  console.error(error);
  await stack.cleanup();
  process.exit(1);
}
