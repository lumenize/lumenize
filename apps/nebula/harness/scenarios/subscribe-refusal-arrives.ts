/**
 * **A refused subscribe reaches the tab at once, on either road a refusal takes.**
 *
 * Every subscribe a `NebulaClient` sends names a result handler, sent `onErrorOnly`, which hands a
 * refusal to the push handler a host-reported error uses. So the subscribe's promise rejects as soon
 * as the refusal arrives, rather than when its 30 s timer gives up. A client's `resources` reach
 * only the mesh node hosting its page, which passage always admits, so limb 1 sends the door's
 * subscribe itself with `lmz.callAsync`, naming a binding that refuses it.
 *
 * Two limbs, both run, with the verdict at the end (`live-scenarios.md`):
 *  1. **`'PROFILE'`, from a tab on the galaxy's host: refused at the Gateway.** The `PROFILE` route
 *     serves nodes named by an id, and the galaxy's name is a scope's, so the tab's own host
 *     refuses the frame and hands the refusal straight back to the call.
 *  2. **`'UNIVERSE'`, from a tab on the Universe's host: refused after the ack.** The call is for
 *     the tab's own host, which runs it in place, admits it, then finds no member named
 *     `resources`, and the refusal rides the fire-back.
 *     Mutation: drop the subscribe's handler, and the refusal arrives only at the 30 s timer.
 *
 * Each limb is its own positive control for the other: the same subscribe, the same owner, a
 * different road. Real logins throughout (ADR-009 rung 1): the run's shared app's owner, signed in
 * by email on the galaxy's host and on the Universe's. `needsContainer = false`.
 */
import assert from 'node:assert/strict';
import { Browser } from '@lumenize/testing';
import { NebulaClient } from '@lumenize/resources/client';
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

  /** Send the door's subscribe to `binding` under the tab's own scope's name, and report the same. */
  async function callOutcome(client: NebulaClient, binding: string, scope: string): Promise<{ refusal: string | null; ms: number }> {
    const started = Date.now();
    const door = client.ctn() as unknown as { resources: { subscribe(version: string, type: string, id: string): never } };
    try {
      await client.lmz.callAsync(binding, scope, door.resources.subscribe(CHAT_MESSAGE_ONTOLOGY_VERSION, 'Chat', crypto.randomUUID()));
      return { refusal: null, ms: Date.now() - started };
    } catch (e) {
      return { refusal: e instanceof Error ? e.message : String(e), ms: Date.now() - started };
    }
  }

  /** Subscribe, and report how the subscribe settled and how long it took. */
  async function subscribeOutcome(client: NebulaClient): Promise<{ refusal: string | null; ms: number }> {
    const started = Date.now();
    const subscription = client.resources.subscribe('Chat', crypto.randomUUID());
    try {
      await subscription.snapshot;
      return { refusal: null, ms: Date.now() - started };
    } catch (e) {
      return { refusal: e instanceof Error ? e.message : String(e), ms: Date.now() - started };
    } finally {
      subscription[Symbol.dispose]();
    }
  }

  const limbs: Array<{ n: number; scope: string; binding: string; road: string; expected: RegExp }> = [
    { n: 1, scope: app.galaxy, binding: 'PROFILE', road: 'at the Gateway',
      expected: new RegExp(`^"${app.galaxy.replace(/\./g, '\\.')}" parses as a scope, and an UnscopedMeshDO never runs under a scope's name`) },
    { n: 2, scope: app.universe, binding: 'UNIVERSE', road: 'after the ack',
      expected: /^No member named 'resources' exists on this node/ },
  ];
  for (const limb of limbs) {
    const client = await tabOn(limb.scope);
    try {
      const { refusal, ms } = limb.binding === 'PROFILE'
        ? await callOutcome(client, limb.binding, limb.scope)
        : await subscribeOutcome(client);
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
