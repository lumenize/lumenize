/**
 * **A refused subscribe reaches the tab at once, on either road a refusal takes.**
 *
 * A `NebulaClient` sends a resource subscribe by `callAsync`. The refusal comes back as the call's
 * outcome, so the subscribe's promise rejects as soon as the refusal arrives, rather than when its
 * 30 s timer gives up. The mesh node hosting a page
 * always admits it, so limbs 1 and 3 subscribe through `client.at` at a `PROFILE`, which holds no
 * Resources plane. They subscribe to `_InviteStatus`, a platform type, since the Client itself
 * refuses an app's type at another mesh node and sends nothing. Every page's host holds a plane, so
 * limb 2 is refused by its plane instead.
 *
 * Every limb runs, with the verdict at the end (`live-scenarios.md`):
 *  1. **`'PROFILE'` under the galaxy's name, from a tab on the galaxy's host: refused at the
 *     Gateway.** The `PROFILE` route serves nodes named by an id, and the galaxy's name is a
 *     scope's, so the tab's own host refuses the frame and hands the refusal straight back.
 *  2. **`'UNIVERSE'`, from a tab on the Universe's host: refused after the ack.** The call is for
 *     the tab's own host, which runs it in place and admits it. It names `Chat` for the id of the
 *     account's `_About`, so the plane refuses it as the wrong type, and the refusal rides the
 *     fire-back.
 *     Mutations: answer a type mismatch with `null`, and the subscribe resolves; hold the Client's
 *     rejection for eight seconds, and the refusal arrives past the limb's five-second bound.
 *  3. **`'PROFILE'` under a profile's id, from the galaxy's host: refused after the ack.** The id
 *     parses as no scope. The Client files the subscribe under that address all the same, and
 *     the Profile's refusal reaches its promise.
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

export const needsContainer = false;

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
  async function subscribeOutcome(client: NebulaClient, profileName?: string, resourceId: string = crypto.randomUUID()): Promise<{ refusal: string | null; ms: number }> {
    const started = Date.now();
    const subscription = profileName === undefined
      ? client.resources.subscribe('Chat', resourceId)
      : client.at({ bindingName: 'PROFILE', instanceName: profileName }).resources.subscribe('_InviteStatus', crypto.randomUUID());
    try {
      await subscription.snapshot;
      return { refusal: null, ms: Date.now() - started };
    } catch (e) {
      return { refusal: e instanceof Error ? e.message : String(e), ms: Date.now() - started };
    } finally {
      subscription[Symbol.dispose]();
    }
  }

  const limbs: Array<{ n: number; scope: string; binding: string; profileName?: string; resourceId?: string; road: string; expected: RegExp }> = [
    { n: 1, scope: app.galaxy, binding: 'PROFILE', profileName: app.galaxy, road: 'at the Gateway',
      expected: new RegExp(`^"${app.galaxy.replace(/\./g, '\\.')}" parses as a scope, and an UnscopedMeshDO never runs under a scope's name`) },
    { n: 2, scope: app.universe, binding: 'UNIVERSE', resourceId: ABOUT_ID, road: 'after the ack',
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
  assert.equal(failures.length, 0, failures.join('\n'));
}
