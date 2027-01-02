/**
 * **One owner cannot drain the zone: the galaxy cap holds where a galaxy is created and where an
 * account is founded, and a superuser's root membership counts none of the zone's galaxies.**
 *
 * The cap is `MAX_GALAXIES_PER_OWNER`, counted live in the Registry over the address's accepted
 * admin memberships, less any at the platform root, and exercised here at its real value: a local
 * create orders no certificate and costs a few Registry rows.
 *
 * Limbs, each isolated (`live.md` — per limb), each refusal matched by its message:
 *
 *  1. **Just below the cap, a create succeeds** — the positive control for limb 2. The signup form
 *     wrote the first app, and the facade writes the rest up to the cap.
 *  2. **At the cap, `createGalaxy` is refused with the cap's message and writes no `Scopes` row.**
 *     *Reds if the check at `createGalaxy` goes (the create succeeds).*
 *  3. **A second account, whose first app would cross the cap, is refused the same way by the signup
 *     form, and is never written**: its address stays free, and the owner holds no membership there.
 *     *Reds if the check at the form goes, or if it runs after the account is written.*
 *  4. **A refused create or form tears nothing down and orders nothing: no scope the refusals named
 *     logs a teardown marker or wakes a certificate order**, while below the cap each site wakes
 *     one — the owner's last create, the form that founded the account, and an Accept on Home after
 *     it. A create the superuser makes last, in limb 5, is what the count waits for. *Reds if the
 *     facade or the form tears down or wakes whatever the Registry answered.*
 *  5. **A superuser accepted at the root creates in a universe they admin while more galaxies than
 *     the cap exist on the zone.** *Reds if the count takes every galaxy on the zone for the root's.*
 *
 * `needsContainer = false` — auth, the Registry and the teardown hook only.
 */
import assert from 'node:assert/strict';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import { GALAXY_CAP_MESSAGE, MAX_GALAXIES_PER_OWNER } from '@lumenize/mesh/client';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar, superuserEmail } from '../lib/harness';
import { letterLink } from '../lib/browser';
import { testSlug } from '../lib/test-scopes';
import { debugLines, settleForAbsence, waitForDebugLines, type DebugLine } from '../lib/stdio';
import {
  provisionAndLogin, refreshAccessToken, requestSignupLink, setCookieHeaders, acceptMembership, submitSignup,
  tradeSignupLink, nicknameFor, loginViaEmail,
} from '../../test/lib/email-login';

export const needsContainer = false;

/** A stable address for this boot, pinned as the bootstrap identity below. */
const SUPERUSER = superuserEmail('cap-superuser@lumenize-test.dev');
const PLATFORM = '_platform';

export const bootVars = {
  AUTH_BOOTSTRAP_EMAIL: SUPERUSER,
  DEBUG: 'nebula.scope.teardown,nebula-auth.facade,nebula-auth.Registry.foundAccount,'
    + 'nebula.Galaxy.orderCertificate,nebula-auth.worker.acceptMembership',
};

/** The refusal MESSAGE, or `null` if the call succeeded — a refusal is matched by what it says. */
async function refusal(op: Promise<unknown>): Promise<string | null> {
  try { await op; return null; } catch (e) { return e instanceof Error ? e.message : String(e); }
}

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const origin = stack.baseUrl.replace(/\/$/, '');
  const universe = testSlug('cap');
  const owner = uniqueTestEmail();
  const drivers: Driver[] = [];

  try {
    // The owner's form writes `crm`, its first app, and accepts; the facade writes the rest. Accepting
    // again on Home answers already-accepted and orders again, as a retry does after a Worker died
    // before its wake; limb 4 counts both sites' wakes.
    const provisioned = await provisionAndLogin({ baseUrl: origin, scope: `${universe}.crm`, email: owner, testToken });
    await acceptMembership(origin, provisioned.session.refreshToken, universe, fetch, nicknameFor(owner));
    const atUniverse = await refreshAccessToken(origin, provisioned.session, universe);
    const driver = await connectDriver(stack, { scope: universe, session: atUniverse });
    drivers.push(driver);

    // ── 1. Just below the cap, a create succeeds ────────────────────────────────────────────────
    for (let i = 2; i <= MAX_GALAXIES_PER_OWNER; i++) {
      assert.deepEqual(await driver.client.scopes.createGalaxy(universe, `g${i}`), { instanceName: `${universe}.g${i}` },
        `create ${i} of ${MAX_GALAXIES_PER_OWNER} must succeed`);
    }
    console.error(`  ✓ limb 1 — the owner reached the cap, ${MAX_GALAXIES_PER_OWNER} apps, the last just below it`);

    // ── 2. At the cap, the create is refused, writes nothing, and tears nothing down ────────────
    const over = `${universe}.over`;
    assert.equal(await refusal(driver.client.scopes.createGalaxy(universe, 'over')), GALAXY_CAP_MESSAGE,
      'the create past the cap must be refused with the cap message');
    const listed = (await driver.client.scopes.expand()).children.map((c) => c.scope);
    assert.equal(listed.length, MAX_GALAXIES_PER_OWNER, 'the universe page must list exactly the cap');
    assert.ok(!listed.includes(over), 'the refused create must write no Scopes row');
    console.error('  ✓ limb 2 — at the cap the create is refused by message and writes nothing');

    // ── 3. A second account, whose first app would cross the cap, is refused by the form ────────
    const second = `${universe}b`;
    const link = await letterLink(testToken, owner, () => requestSignupLink({ baseUrl: origin, email: owner }));
    const refused = await submitSignup(origin, await tradeSignupLink(link), { email: owner, slug: second, appSlug: 'web' });
    assert.equal(refused.status, 403, 'an account past the cap must be refused');
    assert.equal((await refused.json() as { error_description: string }).error_description, GALAXY_CAP_MESSAGE);
    assert.deepEqual(setCookieHeaders(refused), [], 'a refused form must sign nobody in');
    // Nothing was written, or the address would be taken. Limb 5's superuser takes it.
    await loginViaEmail({ baseUrl: origin, authScope: PLATFORM, email: SUPERUSER, testToken });
    const superuser = await provisionAndLogin({ baseUrl: origin, scope: second, email: SUPERUSER, testToken });
    console.error('  ✓ limb 3 — an account past the cap is refused by message, and its address stays free');

    // ── 5. A superuser's root membership counts none of the zone's galaxies ─────────────────────
    // The zone holds the owner's apps, the cap by themselves, and this account's own.
    const atSecond = await connectDriver(stack, { scope: second, session: superuser });
    drivers.push(atSecond);
    assert.deepEqual(await atSecond.client.scopes.createGalaxy(second, 'more'), { instanceName: `${second}.more` },
      'a superuser must be capped by their own universes, never by the zone through the root');
    console.error('  ✓ limb 5 — the superuser created in their own universe past the zone\'s cap');

    // ── 4. A refused create or form orders nothing; below the cap each site does ────────────────
    {
      const last = `${universe}.g${MAX_GALAXIES_PER_OWNER}`;
      const createOp = (a: DebugLine[], target: string, message: string) => a.find((l) => l.namespace === 'nebula-auth.facade.createGalaxy'
        && l.message === message && l.data.target === target)?.data.operationId;
      const acceptOp = (a: DebugLine[], outcome: string) => a.find((l) => l.namespace === 'nebula-auth.worker.acceptMembership'
        && l.data.outcome === outcome && l.data.scope === universe)?.data.operationId;
      // Below the cap: the last create, the form and Home's Accept, then limb 5's create, which ran
      // after every refusal had answered.
      const admittedOps = (a: DebugLine[]) => [createOp(a, last, 'created'), acceptOp(a, 'accepted'), acceptOp(a, 'already-accepted'),
        createOp(a, `${second}.more`, 'created')];
      const refusedOps = (a: DebugLine[]) => [createOp(a, over, 'called'),
        a.find((l) => l.message === 'Signup refused by the galaxy cap' && l.data.slug === second)?.data.operationId];
      const wakesOf = (a: DebugLine[], op: string) => a.filter((l) => l.namespace === 'nebula.Galaxy.orderCertificate' && l.data.operationId === op)
        .map((l) => l.data.instanceName);
      await waitForDebugLines(stack, (a) => [...admittedOps(a), ...refusedOps(a)].every((op) => op !== undefined)
        && admittedOps(a).every((op) => wakesOf(a, op).length > 0), 'a line from each site, and a wake for each it admitted');
      await settleForAbsence();
      const all = debugLines(stack.logs());
      assert.deepEqual(admittedOps(all).map((op) => wakesOf(all, op)), [[last], [`${universe}.crm`], [`${universe}.crm`], [`${second}.more`]],
        "below the cap a create, the form and Home's Accept must each wake their own app's galaxy");
      const refusals = refusedOps(all);
      assert.deepEqual(refusals.map((op) => wakesOf(all, op)), [[], []], 'a refused create or form must wake nothing');
      const teardownsOf = (op: string) => all.filter((l) => l.namespace === 'nebula.scope.teardown' && l.data.operationId === op).length;
      assert.deepEqual(refusals.map(teardownsOf), [0, 0], 'a refused create or form must tear nothing down');
    }
    console.error('  ✓ limb 4 — the refusals tore nothing down and woke nothing, and below the cap each site woke one');
  } finally {
    for (const d of drivers) d.dispose();
  }
}
