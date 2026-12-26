/**
 * **A deploy that cuts a turn short leaves it to continue, with no one acting.**
 *
 * The real-eviction scene for a turn that is stored as it goes. Jennifer founds an app with Studio
 * open, a socket on the Galaxy, and asks for a change long enough to span a deploy. Once the turn's
 * first round is stored, the test Worker is deployed again with an immediate code update, which
 * restarts the Galaxy at once and drops its sockets. A Studio's reconnect, Jennifer's or Austen's,
 * runs the Galaxy's constructor again, and its `onStart` takes the turn up again. The scenario then only watches:
 * its subscriptions were opened before the deploy, and it makes no call to the Galaxy until the
 * turn's reply arrives or a bound passes.
 *
 * It gates on what holds whatever the model writes:
 *
 *  1. **The turn ends in its reply**, which answers the post, with no call from the scenario.
 *     If the bound passes, one call is made, and if the reply follows it, that is reported
 *     and the scenario fails: a deploy then cuts a turn that nothing goes on with.
 *  2. **The Galaxy started again between the first round and the reply.** The Worker's logs hold a
 *     Galaxy start for this app, and the line that says the turn was taken up again, each logged between
 *     the moment the first round was stored and the reply's. Without a start the deploy came too
 *     late to cut the turn, and the run is inconclusive, which fails as such.
 *
 * It reports what the eviction cost: each Studio's connection states, and the calls that were cut off.
 *
 * Deployed only, and only when asked, like `redeploy-strands-no-client`: a local stack has no
 * deploy, and a deploy in the middle of a sweep would restart every other scenario's objects. Run
 * it with `HARNESS_REDEPLOY=1` against the test target alone, after the deploy that put the build
 * there, so this deploy pushes no new image and lands while the turn still runs. It refuses any
 * target but `lumenize-test.dev`, since the command it runs deploys that.
 *
 * `needsContainer = true` — the turn builds.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { Snapshot } from '@lumenize/resources';
import { MESSAGES_NODE_ID, ROUNDS_NODE_ID } from '@lumenize/nebula/client';
import { postsOf } from '@lumenize/resources/client';
import { NEBULA_SUB } from '@lumenize/mesh/client';
import type { DevStack } from '../lib/harness';
import { readDevVar } from '../lib/harness';
import { chatCast } from '../lib/chat-cast';
import { scenarioApp } from '../lib/kept-apps';
import { debugLines, waitForDebugLines, LOG_WAIT_MS, type DebugLine } from '../lib/stdio';
import { CUT_OFF, type StoredRound } from '../../src/model-reply';
import { summaryOf, threadOf, type StudioPost } from '../lib/replies';

export const needsContainer = true;
/** Its subject is one Galaxy's turn, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;

/** Parked in every sweep: its deploy would restart the objects other scenarios are using. */
export const skip = 'run it directly, deployed, with HARNESS_REDEPLOY=1: it redeploys the test Worker';

/** Long enough for a turn taken up again to finish its remaining rounds and build. */
const MESSAGE_BOUND_MS = 10 * 60_000;
/** Long enough for a real turn to store its first round. */
const FIRST_ROUND_MS = 4 * 60_000;
const REQUEST = 'Make these changes one at a time, and build after each one: add a heading that says "Deals", '
  + 'then a short paragraph under it saying what the app is for, then a footer with the year. Report when done.';

/** Poll `check` until it holds or `ms` passes; answers whether it held. */
async function eventually(check: () => boolean, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) return false;
    await new Promise((r) => setTimeout(r, 500));
  }
  return true;
}

export async function run(stack: DevStack): Promise<void> {
  const target = process.env.HARNESS_TARGET_URL;
  if (!target || process.env.HARNESS_REDEPLOY !== '1') {
    console.log('  · skipped: deployed only, with HARNESS_REDEPLOY=1, since it redeploys the test Worker');
    return;
  }
  assert.ok(new URL(target).hostname.endsWith('lumenize-test.dev'),
    `this scenario redeploys the test Worker, and ${target} is not the test target`);

  const app = await scenarioApp(stack, 'cut', readDevVar('TEST_TOKEN'));
  const scope = app.galaxy;
  const cast = await chatCast(stack, scope, readDevVar('TEST_TOKEN'), app.ownerEmail);
  const studio = cast.jennifer.client;
  // Both Studios hold a socket on the Galaxy, and either may be the first Client into the restarted Galaxy.
  const tabs = { jennifer: studio, austen: cast.austen.client };
  const states: Record<string, string[]> = { jennifer: [studio.connectionState], austen: [cast.austen.client.connectionState] };
  const watch = setInterval(() => {
    for (const [name, client] of Object.entries(tabs)) if (states[name]!.at(-1) !== client.connectionState) states[name]!.push(client.connectionState);
  }, 20);
  let disposed = false;
  try {
    // Every subscription is opened before the deploy, so nothing after it calls the Galaxy. Each
    // goes with its client, which the limbs below dispose.
    const thread = studio.resources.subscribeCurrent(postsOf(MESSAGES_NODE_ID));
    const rounds = studio.resources.subscribeCurrent({ typeName: '_ChatRound', nodeId: ROUNDS_NODE_ID, allowScan: true });
    await Promise.all([thread.ready, rounds.ready]);
    const before = new Set(rounds.resourceIds);
    const posted = await studio.postUserMessage(REQUEST);
    const posts = new Set([...thread.resourceIds ?? [], posted]);
    // The agent posts once here, so a post that is not one of those before is the turn's reply.
    const replyId = (): string | undefined => (thread.resourceIds ?? []).find((id) => !posts.has(id));
    const newRounds = (): string[] => (rounds.resourceIds ?? []).filter((id) => !before.has(id));
    // A turn that ends before it stores a round still posts a reply, which says why.
    await eventually(() => newRounds().length > 0 || replyId() !== undefined, FIRST_ROUND_MS);
    if (replyId() !== undefined) {
      const { value } = (await threadOf(studio)).find(({ id }) => id === replyId())!;
      throw new Error(`the turn ended before the deploy began, so it cannot be cut: ${value.content}`);
    }
    assert.ok(newRounds().length > 0, 'the turn stored no round');

    console.log('  · the turn has stored its first round; redeploying the test Worker with an immediate code update…');
    const appDir = fileURLToPath(new URL('../..', import.meta.url));
    const deployed = await new Promise<number | null>((resolve) => {
      const child = spawn('npm', ['run', 'deploy:test', '--', '--durable-objects-code-update-mode', 'immediate'], { cwd: appDir, stdio: 'inherit' });
      const bound = setTimeout(() => { child.kill('SIGINT'); }, 15 * 60_000);
      child.on('close', (code) => { clearTimeout(bound); resolve(code); });
    });
    assert.equal(deployed, 0, `npm run deploy:test exited ${deployed}`);

    // ── LIMB 1: the reply arrives with no call from here ──
    let continuedByUs = false;
    if (!await eventually(() => replyId() !== undefined, MESSAGE_BOUND_MS)) {
      console.log('  · no reply within the bound; posting once, to see whether a call continues the turn');
      posts.add(await studio.postUserMessage('Are you still working on that?'));
      continuedByUs = await eventually(() => replyId() !== undefined, MESSAGE_BOUND_MS);
    }
    console.log(`  · the Studios' sockets went ${JSON.stringify(states)}`);
    assert.ok(!continuedByUs, 'the turn continued only after a call from the scenario: a deploy cut it and nothing went on with it');
    const reply: StudioPost | undefined = (await threadOf(studio)).find(({ id }) => id === replyId());
    assert.ok(reply, 'the turn\'s reply never arrived');
    assert.equal(reply.meta.recordedClaims.sub, NEBULA_SUB);
    assert.deepEqual(reply.value.answers, [posted], 'the reply must answer the post');
    console.log(`  ✓ limb 1 — the turn ended in its reply (stop ${(await summaryOf(studio, reply))?.stop}) with no call from the scenario`);

    // Read while the clients are still connected: when the first round was stored, and what the eviction cut.
    const { snapshots } = await studio.resources.querySnapshots({
      typeName: '_ChatRound', nodeId: ROUNDS_NODE_ID, filter: { 'value.message': reply.id }, allowScan: true,
    });
    const firstRoundAt = snapshots.map(({ meta }) => meta.validFrom).sort()[0]!;
    const cutOff = snapshots.flatMap(({ value, meta }) => (meta.validTo.startsWith('9999')
      ? (value as StoredRound).calls.filter((c) => c.error === CUT_OFF).map(() => (value as StoredRound).index) : []));

    // ── LIMB 2: the Galaxy started again between the first round and the reply ──
    // The restarted Galaxy's start and the turn's lines after it are all logged in the
    // reconnecting Studio's upgrade, whose lines arrive deployed only when its socket closes
    // (`live-scenarios.md` § *Reading the Worker's logs*), so every socket closes first. A line
    // can also come later through Workers Logs, so the limb waits for every line it reads.
    cast.dispose();
    disposed = true;
    const between = (l: DebugLine): boolean => l.at > firstRoundAt && l.at < reply.meta.validFrom;
    const restartsOf = (all: DebugLine[]) => all.filter((l) => l.namespace === 'nebula.Galaxy.onStart' && l.data.name === scope && between(l));
    const takenUpOf = (all: DebugLine[]) => all.filter((l) => l.namespace === 'nebula.Galaxy.turn' && l.message === 'turn taken up again' && l.data.instanceName === scope && between(l));
    const lines = await waitForDebugLines(stack, (all) => restartsOf(all).length > 0 && takenUpOf(all).length > 0,
      'a Galaxy start and the turn taken up again between the first round and the reply', LOG_WAIT_MS).catch(() => debugLines(stack.logs()));
    assert.ok(restartsOf(lines).length > 0, 'INCONCLUSIVE: no Galaxy start was logged between the first round and the reply, so the deploy did not cut the turn');
    assert.ok(takenUpOf(lines).length > 0, 'the restarted Galaxy must log that it took the turn up again');
    // Counted by when each was logged: deployed, the tail and Workers Logs can both deliver one line.
    const distinct = (ls: DebugLine[]): number => new Set(ls.map((l) => l.at)).size;
    console.log(`  ✓ limb 2 — ${distinct(restartsOf(lines))} Galaxy start(s) between the first round and the reply, and the turn was taken up again ${distinct(takenUpOf(lines))} time(s)`);
    // What the eviction cost, reported and never gated.
    console.log(`  · calls cut off, by round: ${JSON.stringify(cutOff)}`);
  } finally {
    clearInterval(watch);
    if (!disposed) cast.dispose();
  }
}
