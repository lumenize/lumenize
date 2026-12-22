/**
 * **Asked for a journal whose entries take photos, the real model declares a `_File[]` field and
 * shows the photos with `FileImage`** — the model's half of the files path, which
 * `website/docs/nebula/files.md` teaches and the guidance tree carries as `.platform/docs/files.md`.
 *
 * One app, one real session, the real model over its configured lane, and the build box. The
 * request names the feature, so the model's freedom does not decide the outcome: a model that read
 * the page writes the field and the component, and one that did not has no other way to know them.
 * When the model asks about the shape instead of building, the scenario answers once that it should
 * go ahead, which the ontology skill's judgment allows.
 *
 * Limbs, each isolated (`live-scenarios.md` — per limb):
 *
 *  1. **The ontology declares a `_File[]` field.** `src/ontology/types.d.ts`, read after the turn,
 *     holds a field typed `_File[]`. *Reds when the files page leaves `website/docs/nebula`.*
 *  2. **A component the turn wrote shows the photos with `FileImage`.** Among the `.vue` files the
 *     turns applied, one imports `FileImage` from `@lumenize/ui`. *Reds as limb 1 does.*
 *
 * What the turns read and how each stopped are REPORTED, never gated.
 *
 * Needs Docker (the build box) and a model lane.
 */
import assert from 'node:assert/strict';
import { DEFAULT_CHAT_ID, MESSAGES_NODE_ID, StudioClient } from '@lumenize/nebula/client';
import type { Galaxy } from '@lumenize/nebula';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar } from '../lib/harness';
import { scenarioApp } from '../lib/kept-apps';
import { waitForReply } from '../lib/replies';
import { checkedTurnCallsOf } from '../lib/turn-calls';

export const needsContainer = true;
/** Its subject is one Galaxy's agent loop, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;

/** A cold real turn with a build or two lives inside this. */
const TURN_TIMEOUT_MS = 900_000; // the server's 14 min generation deadline plus margin

const chatQuery = { typeName: 'Message', nodeId: MESSAGES_NODE_ID, filter: { 'value.chat': DEFAULT_CHAT_ID } };
type Codegen = { appliedPaths?: string[]; stop?: string; rounds?: number };

/** Post `text`, then wait for the agent's durable reply to it. */
async function turn(driver: Driver<StudioClient>, sub: { resourceIds: string[] | undefined }, text: string) {
  const t0 = Date.now();
  const snap = await waitForReply(driver, sub, await driver.client.postUserMessage(text), TURN_TIMEOUT_MS);
  const v = snap.value as { content?: string; codegen?: Codegen };
  console.error(`  ↳ turn replied in ${((Date.now() - t0) / 1000).toFixed(1)}s — stop=${v.codegen?.stop} rounds=${v.codegen?.rounds} applied=${(v.codegen?.appliedPaths ?? []).join(',') || '-'}`);
  return { content: v.content ?? '', codegen: v.codegen, calls: await checkedTurnCallsOf(driver.client, snap.id) };
}

export async function run(stack: DevStack): Promise<void> {
  const app = await scenarioApp(stack, 'journal', readDevVar('TEST_TOKEN'), 'pj');
  const scope = app.galaxy;
  const driver = await connectDriver(stack, { scope, email: app.ownerEmail, Client: StudioClient });
  const failures: string[] = [];
  const limb = (name: string, body: () => void) => {
    try { body(); console.log(`  ✓ ${name}`); } catch (err) { failures.push(`${name}: ${(err as Error).message}`); console.log(`  ✗ ${name}: ${(err as Error).message}`); }
  };
  try {
    using sub = driver.client.resources.subscribeCurrent(chatQuery); await sub.ready;
    const applied = new Set<string>();
    const reads: string[] = [];
    const record = (r: Awaited<ReturnType<typeof turn>>) => {
      for (const p of r.codegen?.appliedPaths ?? []) applied.add(p);
      reads.push(...r.calls.filter((c) => c.name === 'read_file').map((c) => (c.args as { path?: string })?.path ?? ''));
      return r;
    };
    let reply = record(await turn(driver, sub,
      'Build me a photo journal. Each entry has a title, some text, and photos the person adds from their phone. Show each entry with its photos.'));
    if (![...applied].some((p) => p.endsWith('.vue'))) {
      console.error(`  ↳ the first turn wrote no component; it said ${JSON.stringify(reply.content.slice(0, 200))}`);
      reply = record(await turn(driver, sub, 'That sounds right. Go ahead and build it now, using your best judgment for anything else.'));
    }
    const read = (path: string) =>
      driver.client.lmz.callAsync('GALAXY', scope, driver.client.ctn<Galaxy>().readSource(path)) as Promise<string>;
    const ontology = await read('src/ontology/types.d.ts').catch(() => '');
    const components = await Promise.all([...applied].filter((p) => p.endsWith('.vue')).map(async (p) => ({ path: p, text: await read(p).catch(() => '') })));
    console.error(`  ↳ the turns read: ${reads.join(', ') || 'nothing'}; stop=${reply.codegen?.stop}`);

    // Mutation: remove from the embed the files page, the AGENTS.md pointer and bullet, and the
    // api-reference section and row → the model writes a picture loader of its own, and both limbs red.
    limb('the ontology declares a _File[] field', () => {
      assert.match(ontology, /:\s*_File\[\]/, `src/ontology/types.d.ts: ${JSON.stringify(ontology.slice(0, 600))}`);
    });
    limb('a component the turn wrote shows the photos with FileImage', () => {
      const shows = components.filter((c) => /import\s*\{[^}]*\bFileImage\b[^}]*\}\s*from\s*['"]@lumenize\/ui['"]/.test(c.text));
      assert.ok(shows.length > 0, `no component imports FileImage: ${components.map((c) => c.path).join(', ') || 'none written'}`);
    });
  } finally {
    driver.dispose();
  }
  if (failures.length) throw new Error(`${failures.length} limb(s) failed:\n  ${failures.join('\n  ')}`);
}
