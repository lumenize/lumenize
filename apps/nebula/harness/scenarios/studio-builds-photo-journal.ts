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
import { StudioClient } from '@lumenize/nebula/client';
import type { Galaxy } from '@lumenize/nebula';
import type { DevStack } from '../lib/harness';
import { connectDriver, readDevVar } from '../lib/harness';
import { scenarioApp } from '../lib/kept-apps';
import { limbs } from '../lib/limbs';
import { anyStudioTurn, type StudioTurn } from '../lib/studio-turn';

export const needsContainer = true;
/** Its subject is the agent of one Galaxy, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;

export async function run(stack: DevStack): Promise<void> {
  const app = await scenarioApp(stack, 'journal', readDevVar('TEST_TOKEN'), 'pj');
  const scope = app.galaxy;
  const driver = await connectDriver(stack, { scope, email: app.ownerEmail, Client: StudioClient });
  const { limb, finish } = limbs();
  try {
    const applied = new Set<string>();
    const reads: string[] = [];
    const record = (r: StudioTurn) => {
      for (const p of r.wrote) applied.add(p);
      reads.push(...r.calls.filter((c) => c.name === 'read_file').map((c) => (c.args as { path?: string })?.path ?? ''));
      return r;
    };
    let reply = record(await anyStudioTurn(driver.client,
      'Build me a photo journal. Each entry has a title, some text, and photos the person adds from their phone. Show each entry with its photos.'));
    if (![...applied].some((p) => p.endsWith('.vue'))) {
      console.error(`  ↳ the first turn wrote no component; it said ${JSON.stringify(reply.content.slice(0, 200))}`);
      reply = record(await anyStudioTurn(driver.client, 'That sounds right. Go ahead and build it now, using your best judgment for anything else.'));
    }
    const read = (path: string) =>
      driver.client.lmz.callAsync('GALAXY', scope, driver.client.ctn<Galaxy>().readSource(path)) as Promise<string>;
    const ontology = await read('src/ontology/types.d.ts').catch(() => '');
    const components = await Promise.all([...applied].filter((p) => p.endsWith('.vue')).map(async (p) => ({ path: p, text: await read(p).catch(() => '') })));
    console.error(`  ↳ the turns read: ${reads.join(', ') || 'nothing'}; stop=${reply.summary?.stop}`);

    // Mutation: remove from the embed the files page, the AGENTS.md pointer and bullet, and the
    // api-reference section and row → the model writes a picture loader of its own, and both limbs red.
    await limb('the ontology declares a _File[] field', async () => {
      assert.match(ontology, /:\s*_File\[\]/, `src/ontology/types.d.ts: ${JSON.stringify(ontology.slice(0, 600))}`);
    });
    await limb('a component the turn wrote shows the photos with FileImage', async () => {
      const shows = components.filter((c) => /import\s*\{[^}]*\bFileImage\b[^}]*\}\s*from\s*['"]@lumenize\/ui['"]/.test(c.text));
      assert.ok(shows.length > 0, `no component imports FileImage: ${components.map((c) => c.path).join(', ') || 'none written'}`);
    });
  } finally {
    driver.dispose();
  }
  finish();
}
