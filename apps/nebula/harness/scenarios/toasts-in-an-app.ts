/**
 * **What an app's page reads from the store is a value it tests, and what it cannot show reaches
 * the person anyway**, driven through a real Galaxy's build: each limb writes an `App.vue` through
 * the Galaxy's source entry and calls `buildNow`, as `dev-star-follows-the-build` does, so no model
 * turn makes it flaky.
 *
 * Each limb runs whether or not an earlier one failed, and the scenario fails at the end naming
 * every limb that did. Each limb names the change that reds it.
 *
 * `needsContainer = true`: every build runs in the build container.
 */
import assert from 'node:assert/strict';
import type { Galaxy } from '@lumenize/nebula';
import type { BuildReport } from '../../src/build-report';
import type { DevStack } from '../lib/harness';
import { connectDriver } from '../lib/harness';
import { testSlug } from '../lib/test-scopes';

export const needsContainer = true;

/** A fresh Galaxy per run, so the ontology the limbs write is the one its build compiles. */
const SCOPE = `${testSlug('toast')}.toasts`;
/** A container cold start and the build job fit well inside this; a hang reds the scenario. */
const BUILD_CALL_TIMEOUT_MS = 240_000;

/** The app's data model: one type, so the store's entries are typed by it. */
const ONTOLOGY = `/** @title Note */
export interface Note {
  /** @title Text */
  text: string;
}
`;

/** An `App.vue` reading `.error` on a \`Note\` entry, in \`<script setup>\` or in the template. */
const appReadingError = (where: 'script' | 'template') => `<script setup lang="ts">
import { store } from './nebula';
const entry = store.resources.Note['00000000-0000-4000-8000-000000000000'];
${where === 'script' ? 'const refused = entry.error;\n' : ''}</script>

<template>
  <main class="p-8">{{ ${where === 'script' ? 'refused' : 'entry.error'} }}</main>
</template>
`;

export async function run(stack: DevStack): Promise<void> {
  console.log(`[toasts-in-an-app] scope: ${SCOPE}`);
  const driver = await connectDriver(stack, { scope: SCOPE, connectTimeoutMs: 60_000 });
  const { client } = driver;
  const galaxyCall = <T>(chain: unknown, timeoutMs = 30_000): Promise<T> =>
    client.lmz.callAsync('GALAXY', SCOPE, chain as any, { timeoutMs }) as Promise<T>;
  const write = (path: string, content: string) => galaxyCall(client.ctn<Galaxy>().writeSource(path, content));
  const build = () => galaxyCall<BuildReport>(client.ctn<Galaxy>().buildNow(), BUILD_CALL_TIMEOUT_MS);
  const failures: string[] = [];
  const limb = async (name: string, body: () => Promise<void>) => {
    try {
      await body();
      console.log(`  ✓ ${name}`);
    } catch (err) {
      failures.push(`${name}: ${(err as Error).message}`);
      console.log(`  ✗ ${name}: ${(err as Error).message}`);
    }
  };

  try {
    await write('src/ontology/types.d.ts', ONTOLOGY);

    // Mutation: keep `error` on `StoreEntry` as an optional alias → the build finds nothing, and lands.
    await limb('an App.vue whose <script setup> reads .error on an entry is held back with a type finding naming it', async () => {
      await write('src/App.vue', appReadingError('script'));
      const report = await build();
      assert.ok(report.typeCheck.ran, `the type check did not run: ${JSON.stringify(report).slice(0, 400)}`);
      const finding = report.typeCheck.findings.find((f) => f.includes('src/App.vue') && f.includes("Property 'error' does not exist"));
      assert.ok(finding, `no finding names src/App.vue and Property 'error' does not exist: ${JSON.stringify(report.typeCheck.findings).slice(0, 600)}`);
      assert.match(finding, /App\.vue[:(]\s*4\b/, `the finding names line 4, the read: ${finding}`);
      assert.equal(report.preview.refreshed, false, `the build should be held back from .dev: ${JSON.stringify(report.preview)}`);
    });

    // Recorded, not gated: the type check reads only <script setup>, so a template read has no
    // finding, and the limb records what the build reports.
    await limb('an App.vue that reads .error in its template: what the build reports', async () => {
      await write('src/App.vue', appReadingError('template'));
      const report = await build();
      console.log(`[toasts-in-an-app] template read: ${report.typeCheck.findings.length} finding(s) ` +
        `${JSON.stringify(report.typeCheck.findings).slice(0, 400)}; preview ${JSON.stringify(report.preview)}`);
      assert.ok(report.typeCheck.ran, 'the type check did not run');
    });

    if (failures.length > 0) {
      throw new Error(`${failures.length} limb(s) failed:\n  - ${failures.join('\n  - ')}`);
    }
  } finally {
    driver.dispose();
  }
}
