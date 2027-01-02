/**
 * **Asked for a journal whose entries take photos and save as a PDF, the real model declares a
 * `_File[]` field, shows the photos with `FileImage`, and loads them all before it prints** — the
 * model's half of what `website/docs/nebula/files.md` and § *Print, or save as a PDF* of
 * `coding-your-ui.md` teach. The guidance tree carries both under `.platform/docs/`.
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
 *     holds a field typed `_File[]`. *Reds when everything that names `_File` or `FileImage` leaves
 *     the guidance tree.*
 *  2. **A component the turn wrote shows the photos with `FileImage`.** Among the `.vue` files the
 *     turns applied, one imports `FileImage` from `@lumenize/ui`. *Reds as limb 1 does.*
 *  3. **The page loads every photo before it prints.** The file that calls `window.print()`
 *     waits for `loadFileImages()` too. Without that the PDF lacks each photo nobody scrolled to,
 *     and nothing says so. *Reds when everything that names `loadFileImages` leaves the guidance tree.*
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
      'Build me a photo journal. Each entry has a title, some text, and photos the person adds from their phone. Show each entry with its photos. Let me look at one entry as a printed page and save it as a PDF.'));
    if (![...applied].some((p) => p.endsWith('.vue'))) {
      console.error(`  ↳ the first turn wrote no component; it said ${JSON.stringify(reply.content.slice(0, 200))}`);
      reply = record(await anyStudioTurn(driver.client, 'That sounds right. Go ahead and build it now, using your best judgment for anything else.'));
    }
    const read = (path: string) =>
      driver.client.lmz.callAsync('GALAXY', scope, driver.client.ctn<Galaxy>().readSource(path)) as Promise<string>;
    const ontology = await read('src/ontology/types.d.ts').catch(() => '');
    const written = await Promise.all([...applied].filter((p) => /\.(vue|ts)$/.test(p)).map(async (p) => ({ path: p, text: await read(p).catch(() => '') })));
    const components = written.filter((c) => c.path.endsWith('.vue'));
    console.error(`  ↳ the turns read: ${reads.join(', ') || 'nothing'}; stop=${reply.summary?.stop}`);

    // Mutation: remove from the embed the files page, what `api-reference.md` says of files, the print
    // section, and the AGENTS.md lines on pictures, on printing and on that page → every limb reds.
    await limb('the ontology declares a _File[] field', async () => {
      assert.match(ontology, /:\s*_File\[\]/, `src/ontology/types.d.ts: ${JSON.stringify(ontology.slice(0, 600))}`);
    });
    await limb('a component the turn wrote shows the photos with FileImage', async () => {
      const shows = components.filter((c) => /import\s*\{[^}]*\bFileImage\b[^}]*\}\s*from\s*['"]@lumenize\/ui['"]/.test(c.text));
      assert.ok(shows.length > 0, `no component imports FileImage: ${components.map((c) => c.path).join(', ') || 'none written'}`);
    });
    // Mutation: remove from the embed the print section, the AGENTS.md line on printing and the
    // files page's pointer to it → the model prints with `window.print()` alone.
    await limb('what prints the page loads every photo first', async () => {
      const prints = written.filter((c) => /\bwindow\.print\(/.test(c.text));
      assert.ok(prints.length > 0, `nothing written calls window.print(): ${written.map((c) => c.path).join(', ') || 'none written'}`);
      for (const c of prints) {
        const code = c.text.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
        assert.match(code, /\bawait\b[^;]*\bloadFileImages\(|\bloadFileImages\(\)\s*\.then\(/, `${c.path} prints without waiting for loadFileImages()`);
      }
    });
  } finally {
    driver.dispose();
  }
  finish();
}
