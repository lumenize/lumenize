/**
 * The names a person gives as they accept a membership reach everyone watching their profile.
 *
 * The signup form and the consent screen each take the nickname (and the consent screen an optional
 * full name) along with the acceptance, and the auth Worker writes them through
 * `Profile.setDisplayNames` — over the `@rawRpc()` bridge (ADR-023), the one Nebula caller of the
 * Profile's fan-out that brings no mesh call context. The fan-out then pushes the new snapshot to every
 * subscriber through `lmz.broadcast`. The limbs share one real person:
 *
 *  1. **A first acceptance, by the signup form, lands the names without a failure.** No mesh call has
 *     been made to a brand-new person's Profile yet, and nobody is subscribed to it: its first touch is
 *     the `@rawRpc()` entry, which stamps the identity a mesh entry would. The names must be there when
 *     they then subscribe, and the Worker must not have logged a failed display-name write. *Reds
 *     against dropping `@rawRpc()` from `setDisplayNames`, which the entry then refuses.*
 *  2. **A later acceptance, on a consent screen, reaches a live subscriber.** The same person, now
 *     signed in with a tab subscribed to their own profile, claims a tenant Star and accepts it under a
 *     new nickname. That tab must hear the new nickname. *Reds against a `broadcast` that needs a call
 *     context.*
 *
 * ⚠️ **Nothing is constructed.** Both memberships come from real letters and the requests their pages
 * send (ADR-009 rung 1), each with a nickname.
 *
 * ⚠️ **Every limb runs and the verdict comes at the end** (`.claude/rules/live.md`).
 */
import assert from 'node:assert/strict';
import { Browser } from '@lumenize/testing';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import { NebulaClient } from '@lumenize/resources/client';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula/client';
import type { DevStack } from '../lib/harness';
import { readDevVar, scopeUrlOf } from '../lib/harness';
import { letterLink } from '../lib/browser';
import { testSlug } from '../lib/test-scopes';
import { debugLines, waitForDebugLines, type DebugLine } from '../lib/stdio';
import {
  foundAccount, requestStarClaim, refreshAccessToken, consumeLink,
} from '../../test/lib/email-login';

export const needsContainer = false;

/** The accept route's failure warning is what limb 1 looks for, so its namespace must print. */
export const bootVars = { DEBUG: 'nebula-auth.worker.acceptMembership' };

/** A push crosses one process boundary. Past this it is a failure, not slowness. */
const PUSH_TIMEOUT_MS = 8_000;

/** A tab that records every profile snapshot pushed to it. */
class ProfileWatcher extends NebulaClient {
  nicknames: Array<string | undefined> = [];

  override handleProfileUpdate(profileId: string, result: any): void {
    if (result && !(result instanceof Error)) this.nicknames.push(result.value?.nickname);
    return super.handleProfileUpdate(profileId, result);
  }
}

/**
 * ⚠️ **An override is a NEW function, and the mark lives on the function value — so it does not
 * inherit.** Production spells the decorator `@mesh()`; this file runs under `tsx`, which does not
 * transform TC39 decorators, so it sets the same flag the decorator sets.
 */
(ProfileWatcher.prototype.handleProfileUpdate as any)[Symbol.for('lumenize.mesh.callable')] = true;

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const origin = stack.baseUrl.replace(/\/$/, '');
  const person = uniqueTestEmail();
  const first = testSlug('names-a');
  const second = `${first}.first.tenant`;
  const browser = new Browser();
  const results: Array<{ name: string; ok: boolean; detail: string }> = [];
  const record = (name: string, ok: boolean, detail: string) => {
    results.push({ name, ok, detail });
    console.log(`${ok ? '✅' : '❌'} ${name.padEnd(58)} ${detail}`);
  };

  let watcher: ProfileWatcher | undefined;
  try {
    // ── LIMB 1: a first acceptance, on a Profile no mesh call has been made to ─────────────────
    const session = await foundAccount({
      baseUrl: origin, universe: first, appSlug: 'first', email: person, nickname: 'First', testToken, fetchImpl: browser.fetch,
    });
    assert.ok(session, `the account "${first}" could not be founded`);
    const { accessToken, sub } = await refreshAccessToken(origin, session, first, browser.fetch);
    const ctx = browser.context(scopeUrlOf(stack, first));
    watcher = new ProfileWatcher({
      baseUrl: scopeUrlOf(stack, first),
      platformOrigin: origin,
      ontologyVersion: CHAT_MESSAGE_ONTOLOGY_VERSION,
      accessToken,
      instanceName: `${sub}.${crypto.randomUUID().slice(0, 8)}`,
      fetch: ctx.fetch,
      sessionStorage: ctx.sessionStorage,
      BroadcastChannel: ctx.BroadcastChannel,
    });
    const deadline = Date.now() + 30_000;
    while (watcher.connectionState !== 'connected') {
      assert.ok(Date.now() < deadline, `the tab never reached connected (state=${watcher.connectionState})`);
      await new Promise((r) => setTimeout(r, 50));
    }
    const profileId = watcher.claims.profileId;
    assert.ok(profileId, 'the session carries a profileId claim');
    const handle = watcher.subscribeProfile(profileId);
    const initial = await handle.snapshot as { value?: { nickname?: string } } | null;

    // ⚠️ **Wait for the accept's own completion line before counting.** The capture reaches this
    // process late and in bursts, and a count read before the warning arrives passes on a tree where
    // the write failed — measured, one run in two. The acceptance logs `accepted` after any failed
    // write, in the same invocation, so once that line is here the warning would be too; its
    // presence is also what shows the capture works at all.
    const ns = 'nebula-auth.worker.acceptMembership';
    const acceptedIn = (all: DebugLine[]) => all.some((l) => l.namespace === ns && l.message === 'accepted' && l.data.scope === first);
    const lines = await waitForDebugLines(stack, acceptedIn, "the first accept's completion line")
      .catch(() => debugLines(stack.logs()));
    assert.ok(acceptedIn(lines),
      `the first accept's completion line never reached the capture, so its failed writes cannot be counted`);
    const failedWrites = lines.filter((l) => l.namespace === ns && l.message.startsWith('display-name write failed')
      && l.data.sub === sub).length;
    const namesLanded = initial?.value?.nickname === 'First';
    record('first acceptance: the names land, and no write failed',
      namesLanded && failedWrites === 0,
      `the nickname on subscribe is ${JSON.stringify(initial?.value?.nickname)}; ${failedWrites} failed display-name write(s) logged`);

    // ── LIMB 2: a later acceptance, with this person's own tab subscribed ──────────────────────
    //    POSITIVE CONTROL: the tab already heard its initial snapshot, so the subscription is live.
    const heardBefore = watcher.nicknames.length;
    const link = await letterLink(testToken, person, async () => {
      const claimed = await requestStarClaim({ baseUrl: origin, universeGalaxyStarId: second, email: person, fetchImpl: browser.fetch });
      assert.notEqual(claimed, null, `the Star "${second}" was already claimed`);
    });
    const accepted = await consumeLink(link, browser.fetch, { nickname: 'Second' });
    assert.equal(accepted.status, 200, `the Accept for "${second}" answered ${accepted.status}`);
    const pushDeadline = Date.now() + PUSH_TIMEOUT_MS;
    while (!watcher.nicknames.slice(heardBefore).includes('Second') && Date.now() < pushDeadline) {
      await new Promise((r) => setTimeout(r, 150));
    }
    record('a later acceptance reaches the live subscriber',
      heardBefore > 0 && watcher.nicknames.slice(heardBefore).includes('Second'),
      `the tab heard ${heardBefore} snapshot(s) before, then ${JSON.stringify(watcher.nicknames.slice(heardBefore))}`);

    const open = results.filter((r) => !r.ok);
    assert.equal(open.length, 0,
      `${open.length} of ${results.length} display-name properties do not hold:\n` +
      open.map((r) => `  - ${r.name}: ${r.detail}`).join('\n'));
  } finally {
    try { watcher?.[Symbol.dispose](); } catch { /* already disposed */ }
  }
}
