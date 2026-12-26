/**
 * A refusal reaches the real model whole, and every refused build of its turn carries its refusals.
 *
 * The scenario writes a `v-memo` into `src/App.vue` and builds once with no model, through the
 * admin-gated `Galaxy.buildNow()`. That build is refused, and its report holds the refusal as the
 * job formats it: kind, file and line, *Write instead*, and a *Why* ending in its section of
 * `.platform/docs/vapor.md`. Then the owner posts a request to build, and the real model's turn
 * runs.
 *
 * What the model writes is its own, so the turn gates only on what holds whatever it writes: a
 * reply lands, and each build of the turn the source check refused holds the refusals that refused
 * it. How many rounds the fix took, and whether the last build was clean, are printed and gate
 * nothing (`live.md` § *`/live` is the DEFAULT tier*). The baseline lane's `source-refusals.test.ts`
 * scripts the model to check the reply's text itself.
 *
 * Mutation: drop the pointer's append in the job → the first build's *Why* has no `More:`, and
 * the scenario reds there.
 */
import assert from 'node:assert/strict';
import { DEFAULT_CHAT_ID, StudioClient, MESSAGES_NODE_ID } from '@lumenize/nebula/client';
import { problemsOf, stepOk, SKIPPED_FOR_SOURCE_CHECK } from '../../src/build-report';
import type { BuildReport, JobReport } from '../../src/build-report';
import type { Galaxy } from '../../src/galaxy';
import type { DevStack } from '../lib/harness';
import { connectDriver, readDevVar } from '../lib/harness';
import { scenarioApp } from '../lib/kept-apps';
import { turnCallsOf } from '../lib/turn-calls';
import { waitForReply } from '../lib/replies';

export const needsContainer = true;
/** It writes source in one Galaxy, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;

/** A build's call, cold container included. */
const BUILD_CALL_TIMEOUT_MS = 300_000;
/** A model turn lives inside the server's 14-minute generation deadline. */
const TURN_TIMEOUT_MS = 900_000;

/** A component whose seventh line holds the refused construct. */
const SEEDED_APP = [
  '<script setup lang="ts">',
  "import { ref } from 'vue';",
  "const items = ref(['alpha', 'beta']);",
  '</script>',
  '<template>',
  '  <main class="p-4">',
  '    <p v-for="item in items" :key="item" v-memo="[item]">{{ item }}</p>',
  '  </main>',
  '</template>',
  '',
].join('\n');

export async function run(stack: DevStack): Promise<void> {
  const app = await scenarioApp(stack, 'refusal', readDevVar('TEST_TOKEN'), 'refusal');
  const scope = app.galaxy;
  const driver = await connectDriver(stack, { scope, email: app.ownerEmail, Client: StudioClient, connectTimeoutMs: 60_000 });
  const { client } = driver;
  try {
    // ── The build with no model: refused, with the whole refusal and its pointer ──
    await client.lmz.callAsync('GALAXY', scope, client.ctn<Galaxy>().writeSource('src/App.vue', SEEDED_APP));
    const first = await client.lmz.callAsync('GALAXY', scope, client.ctn<Galaxy>().buildNow(),
      { timeoutMs: BUILD_CALL_TIMEOUT_MS }) as BuildReport;
    assert.ok(stepOk(first.container), `the build box should run, got ${JSON.stringify(first.container)}`);
    const refusals = problemsOf(first).refusals;
    const memo = refusals.find((r) => r.startsWith('[v-memo] '));
    assert.ok(memo, `the first build should be refused for its v-memo: ${JSON.stringify(first.sourceCheck).slice(0, 600)}`);
    const lines = memo.split('\n');
    assert.equal(lines[0], '[v-memo] src/App.vue:7  v-memo="[item]"', 'the refusal names its kind, file, line and construct');
    assert.ok(lines.some((l) => /^\s+Write instead:\s+\S/.test(l)), `the refusal carries a Write instead: ${memo}`);
    const why = lines.find((l) => /^\s+Why: /.test(l));
    assert.ok(why?.endsWith('More: .platform/docs/vapor.md § v-memo'), `the refusal's Why ends in its section of vapor.md: ${why}`);
    assert.deepEqual(first.bundle, { ran: false, why: SKIPPED_FOR_SOURCE_CHECK }, 'a refused build never bundles');
    assert.equal(first.preview.refreshed, false, 'a refused build never lands');

    // ── The real model's turn ──
    using sub = client.resources.subscribeCurrent({
      typeName: 'Message', nodeId: MESSAGES_NODE_ID, filter: { 'value.chat': DEFAULT_CHAT_ID },
    });
    await sub.ready;
    const t0 = Date.now();
    const postId = await client.postUserMessage('Build the app, and fix whatever the build refuses.');
    const agentId = (await waitForReply(driver, sub, postId, TURN_TIMEOUT_MS)).id;

    const builds = (await turnCallsOf(client, agentId)).filter((c) => c.name === 'build' && c.result !== undefined)
      .map((c) => ({ round: c.round, report: c.result as JobReport }));
    const refused = builds.filter((b) => !b.report.bundle.ran && b.report.bundle.why === SKIPPED_FOR_SOURCE_CHECK);
    for (const b of refused) {
      assert.ok(problemsOf(b.report).refusals.length > 0,
        `round ${b.round}'s build was skipped for the source check, and its stored result holds no refusal`);
    }

    // Reported, never gated: what the model chose.
    const fixedAt = builds.find((b) => problemsOf(b.report).refusals.length === 0);
    console.error(`[refusal-reaches-the-model] turn took ${((Date.now() - t0) / 1000).toFixed(1)}s; ` +
      `${builds.length} build(s), ${refused.length} refused; ` +
      (fixedAt ? `first build with no refusal in round ${fixedAt.round}` : 'no build of the turn was free of refusals'));
  } finally {
    driver.dispose();
  }
}
