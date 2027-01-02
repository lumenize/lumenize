/**
 * **A refused subscribe reaches the tab at once, on either road a refusal takes.**
 *
 * A `NebulaClient`'s subscribe joins the batch it sends the subscription's mesh node. A refusal of
 * that batch's call rejects the subscribe as soon as it arrives, rather than when the call's 30 s
 * timer gives up. The mesh node hosting a page always admits the call, so limbs 1 and 3 subscribe
 * through `client.at` at a `PROFILE`, which holds no Resources plane. They subscribe to
 * `_InviteStatus`, a platform type, since the Client itself refuses an app's type at another mesh
 * node and sends nothing. Every page's host holds a plane, so limb 2 is answered by its plane.
 *
 * Every limb runs, with the verdict at the end (`live-scenarios.md`):
 *  1. **`'PROFILE'` under the galaxy's name, from a tab on the galaxy's host: refused at the
 *     Gateway.** The `PROFILE` route serves nodes named by an id, and the galaxy's name is a
 *     scope's, so the tab's own host refuses the frame and hands the refusal straight back.
 *  2. **`'UNIVERSE'`, from a tab on the Universe's host: refused by the Client.** The batch names
 *     the id of the account's `_About`, and a batch names no type, so the plane answers with the
 *     `_About`. The subscribe named `Chat`, so the Client refuses it as the wrong type.
 *     Mutations: drop the Client's type check, and the subscribe resolves; hold the Client's
 *     rejection for eight seconds, and the refusal arrives past the limb's five-second bound.
 *  3. **`'PROFILE'` under a profile's id, from the galaxy's host: refused after the ack.** The id
 *     parses as no scope. The Client files the subscribe under that address all the same, and
 *     the Profile's refusal reaches its promise.
 *  4. **A subscribe of the right type, made while the refused one of limb 2's kind is still held,
 *     stays on the list once the refused handle goes.** The barrier is a third subscribe, whose
 *     batch names every subscription the tab holds. Mutation: leave the refused subscription's
 *     state behind, and disposing its handle takes the second subscription off the list.
 *  5. **Three refused subscribes at one Profile leave the page connected.** Each refusal ends the
 *     only subscription its batch named, so nothing goes again and none counts toward the stop.
 *     Mutation: count each such refusal, and the third stops the page.
 *
 * Each limb is a positive control for the others: a subscribe by the same owner, on a
 * different road. Real logins throughout (ADR-009 rung 1): the run's shared app's owner, signed in
 * by email on the galaxy's host and on the Universe's. `needsContainer = false`.
 */
import assert from 'node:assert/strict';
import { Browser } from '@lumenize/testing';
import { ABOUT_ID, NebulaClient } from '@lumenize/resources/client';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula/client';
import type { DevStack } from '../lib/harness';
import { readDevVar, scopeUrlOf } from '../lib/harness';
import { provisionAndLogin } from '../../test/lib/email-login';
import { sharedApp } from '../lib/shared-app';
import { syncAnswers, waitForDebugLines } from '../lib/stdio';

export const needsContainer = false;
export const bootVars = { DEBUG: 'nebula.Resources.sync' };

/** Well inside the 30 s timer, so a refusal that waited for it fails the limb. */
const PROMPT_MS = 5_000;

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const origin = stack.baseUrl.replace(/\/$/, '');
  const app = await sharedApp(stack, testToken);
  const sessions = {
    [app.galaxy]: await provisionAndLogin({ baseUrl: origin, scope: app.galaxy, email: app.ownerEmail, testToken }),
    [app.universe]: await provisionAndLogin({ baseUrl: origin, scope: app.universe, email: app.ownerEmail, testToken }),
  };
  const failures: string[] = [];

  /** A tab on `scope`'s host. */
  async function tabOn(scope: string): Promise<NebulaClient> {
    const session = sessions[scope]!;
    const ctx = new Browser().context(scopeUrlOf(stack, scope));
    const client = new NebulaClient({
      baseUrl: scopeUrlOf(stack, scope),
      platformOrigin: stack.baseUrl,
      ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
      accessToken: session.accessToken,
      instanceName: `${session.sub}.${crypto.randomUUID().slice(0, 8)}`,
      fetch: ctx.fetch,
      sessionStorage: ctx.sessionStorage,
      BroadcastChannel: ctx.BroadcastChannel,
    });
    const deadline = Date.now() + 30_000;
    while (client.connectionState !== 'connected') {
      assert.ok(Date.now() < deadline, `the tab on ${scope} never connected (state=${client.connectionState})`);
      await new Promise((r) => setTimeout(r, 50));
    }
    return client;
  }

  /** Subscribe, and report how the subscribe settled and how long it took. */
  /** How `promise` settled, or `(no answer)` past twice the limb's bound, so a subscribe that never
   *  settles is a limb's ✗ rather than a hung run. */
  async function settled<T>(promise: Promise<T>): Promise<{ ok: true; value: T } | { ok: false; why: string }> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unanswered = new Promise<{ ok: false; why: string }>((resolve) => {
      timer = setTimeout(() => resolve({ ok: false, why: '(no answer)' }), 2 * PROMPT_MS);
    });
    try {
      return await Promise.race([
        promise.then((value) => ({ ok: true as const, value }), (e: unknown) => ({ ok: false as const, why: e instanceof Error ? e.message : String(e) })),
        unanswered,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function subscribeOutcome(client: NebulaClient, profileName?: string, resourceId: string = crypto.randomUUID()): Promise<{ refusal: string | null; ms: number }> {
    const started = Date.now();
    const subscription = profileName === undefined
      ? client.resources.subscribe('Chat', resourceId)
      : client.at({ bindingName: 'PROFILE', instanceName: profileName }).resources.subscribe('_InviteStatus', crypto.randomUUID());
    try {
      const outcome = await settled(subscription.snapshot);
      return { refusal: outcome.ok ? null : outcome.why, ms: Date.now() - started };
    } finally {
      subscription[Symbol.dispose]();
    }
  }

  const limbs: Array<{ n: number; scope: string; binding: string; profileName?: string; resourceId?: string; road: string; expected: RegExp }> = [
    { n: 1, scope: app.galaxy, binding: 'PROFILE', profileName: app.galaxy, road: 'at the Gateway',
      expected: new RegExp(`^"${app.galaxy.replace(/\./g, '\\.')}" parses as a scope, and an UnscopedMeshDO never runs under a scope's name`) },
    { n: 2, scope: app.universe, binding: 'UNIVERSE', resourceId: ABOUT_ID, road: 'by the Client',
      expected: new RegExp(`^Resource type mismatch: '${ABOUT_ID}' is type '_About', requested 'Chat'$`) },
    { n: 3, scope: app.galaxy, binding: 'PROFILE', profileName: crypto.randomUUID(), road: 'after the ack, at a Profile',
      expected: /^No member named 'resources' exists on this node/ },
  ];
  for (const limb of limbs) {
    const client = await tabOn(limb.scope);
    try {
      const { refusal, ms } = await subscribeOutcome(client, limb.profileName, limb.resourceId);
      if (refusal !== null && limb.expected.test(refusal) && ms < PROMPT_MS) {
        console.log(`  ✓ limb ${limb.n} — a subscribe refused ${limb.road} rejects in ${ms} ms`);
      } else {
        const got = `${refusal ?? '(resolved)'} after ${ms} ms`;
        console.log(`  ✗ limb ${limb.n} — got ${got}`);
        failures.push(`limb ${limb.n}: a subscribe through '${limb.binding}' should be refused ${limb.road} within ${PROMPT_MS} ms. Got: ${got}`);
      }
    } finally {
      client[Symbol.dispose]();
    }
  }

  // ── LIMB 4: the right type, subscribed beside a refused subscribe, outlives its handle ─────────
  {
    const client = await tabOn(app.universe);
    try {
      const wrong = client.resources.subscribe('Chat', ABOUT_ID);
      const wrongOutcome = await settled(wrong.snapshot);
      const refused = !wrongOutcome.ok && wrongOutcome.why !== '(no answer)';
      const right = client.resources.subscribe('_About', ABOUT_ID);
      const rightOutcome = await settled(right.snapshot);
      const held = rightOutcome.ok ? rightOutcome.value : null;
      wrong[Symbol.dispose]();
      const barrier = crypto.randomUUID();
      using _barrier = client.resources.subscribe('_About', barrier);
      await settled(_barrier.snapshot);
      const lines = await waitForDebugLines(stack, (all) => syncAnswers(all, client.lmz.instanceName, { firstOnly: true })
        .some((l) => barrier in (l.data.subscriptions ?? {})), 'limb 4: the barrier batch');
      const named = syncAnswers(lines, client.lmz.instanceName, { firstOnly: true })
        .filter((l) => barrier in (l.data.subscriptions ?? {})).every((l) => ABOUT_ID in l.data.subscriptions);
      right[Symbol.dispose]();
      if (refused && held !== null && named) {
        console.log('  ✓ limb 4 — the right type outlives the refused handle beside it');
      } else {
        console.log(`  ✗ limb 4 — refused ${refused}, held ${held !== null}, the barrier batch names it ${named}`);
        failures.push(`limb 4: a subscribe of the right type should stay on the list once the refused one's handle goes (refused ${refused}, held ${held !== null}, named ${named})`);
      }
    } finally {
      client[Symbol.dispose]();
    }
  }

  // ── LIMB 5: three refusals at one Profile, and the page stays connected ───────────────────────
  {
    const client = await tabOn(app.galaxy);
    try {
      const profile = crypto.randomUUID();
      const refusals: Array<string | null> = [];
      for (let i = 0; i < 3; i++) refusals.push((await subscribeOutcome(client, profile)).refusal);
      // A positive control: the page's own host still answers.
      const own = client.resources.subscribe('_About', ABOUT_ID);
      const ownOutcome = await settled(own.snapshot);
      const ownHeld = ownOutcome.ok && ownOutcome.value !== null;
      own[Symbol.dispose]();
      if (refusals.every((r) => r !== null && r !== '(no answer)') && client.connectionState === 'connected' && ownHeld) {
        console.log('  ✓ limb 5 — three refusals at one Profile leave the page connected');
      } else {
        console.log(`  ✗ limb 5 — refusals ${JSON.stringify(refusals)}, state ${client.connectionState}, own host answered ${ownHeld}`);
        failures.push(`limb 5: three refused subscribes at one Profile should leave the page connected (state ${client.connectionState}, own host answered ${ownHeld}, refusals ${JSON.stringify(refusals)})`);
      }
    } finally {
      client[Symbol.dispose]();
    }
  }
  assert.equal(failures.length, 0, failures.join('\n'));
}
