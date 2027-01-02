/**
 * Drive ONE real codegen turn through the shipping Workers-AI REST transport — via the
 * POST-COLLAPSE trigger: `postUserMessage` commits the person's `_ChatMessage`, the Galaxy's
 * commit hook starts the turn (one assembly with every guidance layer and the full tool
 * set, under the poster's own authority; the first write warms the build box), and
 * completion is OBSERVED ON THE SUBSCRIPTION TO THE CHAT'S POSTS — the same way the product
 * observes it, with no reply channel at all.
 *
 * The subject is the REST lane of `apps/nebula/src/model-call.ts` — specifically that gateway routing is a
 * `cf-aig-gateway-id` header on the ordinary `/ai/run/{model}` URL rather than a second
 * origin, so there is one URL for every configuration. A wrong URL, a stale envelope shape,
 * or an auth regression all land here as a failed turn.
 *
 * ⚠️ **A broken model call HANGS rather than rejecting**, which is why the deadline below
 * is the real assertion and not a nicety: the triggered turn runs detached server-side, so
 * a throwing transport just means NO agent post ever lands — silence, not an error.
 * Bounding the subscription wait converts that silence into a loud failure. (Same trap
 * `live.md` warns about: a hang reads as a slow boot.)
 *
 * ⚠️ **Deliberately asserts TRANSPORT, not model quality.** Whether the model wrote good Vue
 * is a different question with a different failure mode. What is asserted is that a
 * well-formed agent reply landed durably, answering the posted message, from a turn whose rounds
 * hold what the model sent. Generation quality is reported, not gated.
 *
 * It also asserts where the turn's stream chunks go: the poster's tab is hosted by the Galaxy
 * running the turn, so each chunk reaches it in place, as the Galaxy's `delivered in place` line
 * says, and never by a Workers RPC to the Galaxy itself. A tab cannot tell the two apart, since the
 * frame it receives is the same, so the log line is the only witness; the limb asks for one such
 * line, not one per chunk, because a deployed target's log channels drop lines. Mutation: route a
 * push to a Client this node hosts through a stub; no line is logged though the chunks still arrive.
 *
 * Requires the `env.AI`-free REST lane: `WORKERS_AI_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` in
 * `.dev.vars` (`runModel` prefers REST whenever the token is present). `CF_AI_GATEWAY` is
 * OPTIONAL and unset by default — see `overRest`'s JSDoc there for why that default is a
 * decision rather than an omission.
 */
import assert from 'node:assert/strict';
import { StudioClient, MESSAGES_NODE_ID, roundsOf, thoughtProcess, turnCalls } from '@lumenize/nebula/client';
import { postsOf } from '@lumenize/resources/client';
import type { DevStack } from '../lib/harness';
import { connectDriver, readDevVar } from '../lib/harness';
import { scenarioApp } from '../lib/kept-apps';
import { waitForReply } from '../lib/replies';
import type { StoredRound } from '../../src/model-reply';
import { debugLines } from '../lib/stdio';

/** `nebula.Galaxy.model` writes only when Workers AI refuses a call, with the whole body the reply cuts short. */
export const bootVars = { DEBUG: 'lmz.mesh.lmzApi.dispatchEnvelope,nebula.Galaxy.model' };
/** Its subject is one Galaxy's codegen turn, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;

/** A galaxy of this scenario's own, never shared, since codegen writes source: a leased kept app
 *  deployed, reset to a fresh signup, or a fresh `test-` app locally. */
let SCOPE: string;

/** A cold model turn lives inside this budget. */
const TURN_TIMEOUT_MS = 900_000; // tracks the server's 14 min generation deadline plus margin (32-round cap)

export async function run(stack: DevStack): Promise<void> {
  // Fail on the PRECONDITION rather than silently proving the binding lane instead. Without a
  // token `runModel` falls through to `env.AI`, which would pass this scenario green while
  // exercising none of the code it exists to cover.
  const optionalDevVar = (name: string): string | undefined => {
    try { return readDevVar(name); } catch { return undefined; }
  };
  const token = optionalDevVar('WORKERS_AI_TOKEN');
  const account = optionalDevVar('CLOUDFLARE_ACCOUNT_ID');
  assert.ok(token && account,
    'this scenario covers the REST lane — WORKERS_AI_TOKEN + CLOUDFLARE_ACCOUNT_ID must be in .dev.vars');
  const gateway = optionalDevVar('CF_AI_GATEWAY');
  console.error(`[studio-codegen-rest] gateway routing: ${gateway ? `cf-aig-gateway-id: ${gateway}` : 'off (no CF_AI_GATEWAY)'}`);

  const app = await scenarioApp(stack, 'codegen', readDevVar('TEST_TOKEN'), 'codegen');
  SCOPE = app.galaxy;
  const driver = await connectDriver(stack, { scope: SCOPE, email: app.ownerEmail, Client: StudioClient });
  try {
    // Subscribe FIRST (the product's shape), then post — the reply arrives on the query.
    using sub = driver.client.resources.subscribeCurrent(postsOf(MESSAGES_NODE_ID));
    await sub.ready;

    // Every chunk of this turn that reaches the poster's own tab.
    let chunks = 0;
    let posted: string | undefined;
    driver.client.onStreamChunk((_messageId, _text, post) => { if (post === posted) chunks += 1; });

    const t0 = Date.now();
    posted = await driver.client.postUserMessage(
      'Add a button labelled Ping that appends the word pong to a list.',
    );
    const reply = await waitForReply(driver, sub, posted, TURN_TIMEOUT_MS);
    const elapsed = ((Date.now() - t0) / 1000).toFixed(1);

    // The transport assertions: a real, well-formed durable reply.
    const { content = '' } = reply.value as { content?: string };
    assert.ok(content.length > 0, 'agent reply must carry non-empty content');
    const { summary } = reply;
    assert.ok(summary, 'the reply must come from a turn');
    assert.ok(!['error', 'model-refused'].includes(summary.stop), `the model must answer the turn's calls, and it stopped with ${summary.stop}: ${summary.detail}`);
    const rounds = (await driver.client.resources.queryCurrent(roundsOf(reply.id))).snapshots;
    assert.ok(rounds.some(({ value }) => { const { text, reasoning, calls } = value as StoredRound; return text || reasoning || calls.length > 0; }),
      'some round must hold words, reasoning or a call: with none, nothing came back from the model even though a post landed');

    // The chunks: the Galaxy hosts the poster's tab, so it delivers each one in place.
    assert.ok(chunks > 0, 'no stream chunk of the turn reached the poster\'s tab');
    const address = `${SCOPE}/${driver.client.lmz.instanceName}`;
    {
      // One line is the assertion, and the count is only reported. A deployed target's log channels
      // drop lines, so a line for every chunk cannot be asked there, while one branch decides how
      // every chunk to this address travels: sent through a stub, none of them logs the line.
      const inPlaceCount = () => debugLines(stack.logs()).filter((e) => e.message === 'delivered in place'
        && e.data.bindingName === 'GALAXY' && e.data.instanceName === address
        && e.data.method === 'handleStreamChunk').length;
      // The lines reach this process late and in bursts, so the read waits for the first.
      const waitedOut = Date.now() + 60_000;
      while (inPlaceCount() === 0 && Date.now() < waitedOut) await new Promise((r) => setTimeout(r, 200));
      const inPlace = inPlaceCount();
      assert.ok(inPlace > 0,
        `${chunks} chunk(s) reached the tab, but the Galaxy logged no in-place delivery to ${address}`);
      console.error(`[studio-codegen-rest] ${chunks} chunk(s) reached the tab; ${inPlace} in-place delivery line(s) read`);
    }

    console.error(`[studio-codegen-rest] turn completed in ${elapsed}s`);
    console.error(`[studio-codegen-rest] reply: ${content}`);
    // Reported, NOT asserted — model quality is a separate failure mode (see the header).
    const thought = thoughtProcess(rounds, summary);
    console.error(`[studio-codegen-rest] thought process (${thought.length} chars): ${thought.slice(0, 400)}`);
    // What the turn cost: its rounds, its build calls, each a container cycle, and what its last
    // build checked. Never gated: a threshold invented before anyone
    // has felt loop latency is a number to argue with, not evidence.
    const buildCalls = turnCalls(rounds).filter((t) => t.name === 'build').length;
    console.error(`[studio-codegen-rest] rounds=${summary.rounds} buildCycles=${buildCalls} ` +
      `checked=${JSON.stringify(summary.build?.checked ?? [])} findings=${summary.build?.findings.length ?? 0} refusals=${summary.build?.refusals.length ?? 0}`);
  } finally {
    driver.dispose();
  }
}
