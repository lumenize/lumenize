/**
 * **A galaxy's certificate order is woken by name, only from our own code, and only for a galaxy
 * that stands.**
 *
 * Creating a galaxy orders its certificate pack, and the order starts when the auth layer's
 * `orderCertificate` hook calls the Galaxy's `@rawRpc()` entry, after a create or a founding's
 * acceptance. The local stack's origin is `http`, so the Galaxy records the wake and orders
 * nothing; what this scenario watches is the wake's marker, `nebula.Galaxy.orderCertificate`, which
 * carries the Galaxy's own `this.lmz.instanceName` and the operation that woke it.
 *
 * Limbs, each matched by the operation id the waking request logged. There is no limb 2:
 *
 *  1. **The signup form wakes the app it founds, by name, with no Accept after it.** *Reds if the form
 *     fires no hook, or if the `@rawRpc()` entry stamps no identity: the marker then names no
 *     instance.*
 *  3. **A create through the facade wakes the new galaxy.**
 *  4. **A universe admin's mesh call to a galaxy nobody created wakes nothing**, and every marker
 *     in the run belongs to a waking request. *Reds if `onStart` orders.* Positive control: the
 *     call reached the Galaxy, whose entry marker names it.
 *  5. **Accepting again from Home wakes a standing galaxy, and wakes nothing once it is deleted.**
 *     Already accepted orders too, since a Worker that died before its wake leaves nothing else to
 *     retry it, so the first re-accept is the positive control. *Reds if the Registry names the
 *     account's app from anything but its standing row.*
 *  6. **The `http` origin orders nothing**: no Galaxy logs a certificate call. *Reds if a local
 *     Galaxy orders, since it then finds no token to order with.*
 *
 * Every limb reads the Worker's logs, in both venues (`live-scenarios.md` § *Reading the Worker's
 * logs*).
 *
 * `needsContainer = false` — auth, the Registry, the Galaxy's entry and the teardown hook only.
 */
import assert from 'node:assert/strict';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import type { Galaxy } from '../../src/galaxy';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar } from '../lib/harness';
import { testSlug } from '../lib/test-scopes';
import { debugLines, loggedAfter, settleForAbsence, waitForDebugLines, type DebugLine } from '../lib/stdio';
import { provisionAndLogin, refreshAccessToken, acceptMembership } from '../../test/lib/email-login';

export const needsContainer = false;

export const bootVars = {
  DEBUG: 'nebula.Galaxy.orderCertificate,nebula.Galaxy.certificate,nebula-auth.worker.acceptMembership,'
    + 'nebula-auth.facade.createGalaxy,lmz.mesh.ScopedMeshDO.passage',
};

const WAKE = 'nebula.Galaxy.orderCertificate';
const ACCEPTED = 'nebula-auth.worker.acceptMembership';

/**
 * The first acceptance logged after `after` that answered `outcome` for `scope`, once its completion
 * line lands: its operation id, and the line itself for the next read to start after.
 */
async function acceptance(stack: DevStack, scope: string, outcome: string, after?: DebugLine): Promise<{ op: string; line: DebugLine }> {
  const match = (l: DebugLine) => l.namespace === ACCEPTED && l.message === 'accepted'
    && l.data.scope === scope && l.data.outcome === outcome && (after === undefined || loggedAfter(l, after));
  const all = await waitForDebugLines(stack, (a) => a.some(match), `the ${outcome} acceptance of ${scope}`);
  const line = all.filter(match).reduce((first, l) => (loggedAfter(first, l) ? l : first));
  return { op: line.data.operationId, line };
}

/** Whether a line is a create's or an acceptance's completion — the requests that may wake. */
const isWaker = (l: DebugLine) => (l.namespace === ACCEPTED && l.message === 'accepted')
  || (l.namespace === 'nebula-auth.facade.createGalaxy' && l.message === 'created');

/**
 * The galaxies `op` woke, read once its completion line and every wake in `expected` are in. A wake
 * is logged by the Galaxy's own invocation, which the request awaits, so a local stack prints it
 * first; a deployed capture can deliver it after the completion line, or minutes later from Workers
 * Logs. So a read expecting none settles first (`settleForAbsence`).
 */
async function wakesOf(stack: DevStack, op: string, expected: string[]): Promise<string[]> {
  const woke = (all: DebugLine[]) => all.filter((l) => l.namespace === WAKE && l.data.operationId === op)
    .map((l) => l.data.instanceName as string);
  await waitForDebugLines(stack, (a) => a.some((l) => l.data.operationId === op && isWaker(l)), `the completion line of ${op}`);
  // A wake that never comes is the assertion's to report, so a timeout here falls through to it.
  await waitForDebugLines(stack, (a) => expected.every((n) => woke(a).includes(n)), `the wakes of ${op}`).catch(() => undefined);
  if (expected.length === 0) await settleForAbsence();
  return woke(debugLines(stack.logs()));
}

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const origin = stack.baseUrl.replace(/\/$/, '');
  const drivers: Driver[] = [];

  try {
    // ── 1. The signup form wakes the app it founds, by name ─────────────────────────────────────
    const universe = testSlug('cw');
    const owner = uniqueTestEmail();
    const provisioned = await provisionAndLogin({ baseUrl: origin, scope: `${universe}.crm`, email: owner, testToken });
    {
      const { op } = await acceptance(stack, universe, 'accepted');
      assert.deepEqual(await wakesOf(stack, op, [`${universe}.crm`]), [`${universe}.crm`],
        'the signup form must wake the app it founds, named by its own instanceName');
    }
    console.error(`  ✓ limb 1 — the signup form woke ${universe}.crm by name`);

    // ── 3. A facade create wakes the new galaxy ─────────────────────────────────────────────────
    const atUniverse = await refreshAccessToken(origin, provisioned.session, universe);
    const driver = await connectDriver(stack, { scope: universe, session: atUniverse });
    drivers.push(driver);
    assert.deepEqual(await driver.client.scopes.createGalaxy(universe, 'web'), { instanceName: `${universe}.web` });
    {
      const created = await waitForDebugLines(stack, (a) => a.some((l) => l.namespace === 'nebula-auth.facade.createGalaxy'
        && l.message === 'created' && l.data.target === `${universe}.web`), 'the create\'s completion line');
      const op = created.find((l) => l.namespace === 'nebula-auth.facade.createGalaxy' && l.message === 'created'
        && l.data.target === `${universe}.web`)!.data.operationId;
      assert.deepEqual(await wakesOf(stack, op, [`${universe}.web`]), [`${universe}.web`],
        'a facade create must wake the galaxy it created');
    }
    console.error(`  ✓ limb 3 — the facade create woke ${universe}.web`);

    // ── 4. A mesh call to a galaxy nobody created wakes nothing ─────────────────────────────────
    const never = `${universe}.never`;
    // `getCurrentOntology` checks nothing past passage, and a Galaxy with no landed build answers
    // null, so a null back means the call reached it. Mutation: refuse the never-created name at
    // passage → callAsync rejects.
    const row = await driver.client.lmz.callAsync('GALAXY', never, driver.client.ctn<Galaxy>().getCurrentOntology());
    assert.equal(row, null, 'the call must reach the never-created Galaxy, which has no landed build');
    {
      const all = await waitForDebugLines(stack, (a) => a.some((l) => l.namespace === 'lmz.mesh.ScopedMeshDO.passage'
        && l.data.instanceName === never), `the never-created Galaxy's entry marker`);
      // This run's galaxies only: a deployed Worker is shared, and another run's wake can arrive
      // ahead of its own completion line.
      const ours = (name: string) => name.startsWith(`${universe}.`);
      const wakers = new Set(all.filter(isWaker).map((l) => l.data.operationId));
      const stray = all.filter((l) => l.namespace === WAKE && ours(l.data.instanceName) && !wakers.has(l.data.operationId));
      assert.deepEqual(stray.map((l) => l.data), [], 'every wake must belong to a create or an acceptance');
    }
    console.error(`  ✓ limb 4 — a mesh call reached ${never} and woke nothing`);

    // ── 5. A re-accept wakes a standing galaxy, and nothing once it is deleted ──────────────────
    const lone = testSlug('cwl');
    const loner = await provisionAndLogin({ baseUrl: origin, scope: `${lone}.crm`, email: uniqueTestEmail(), testToken });
    // The re-accepts here are read after the line of the acceptance that founded the account.
    let previous = (await acceptance(stack, lone, 'accepted')).line;
    const reaccept = () => acceptMembership(origin, loner.session.refreshToken, lone);
    await reaccept();
    {
      const first = await acceptance(stack, lone, 'already-accepted', previous);
      assert.deepEqual(await wakesOf(stack, first.op, [`${lone}.crm`]), [`${lone}.crm`],
        'an already-accepted re-accept must wake the standing galaxy');
      previous = first.line;
    }
    const atLone = await connectDriver(stack, { scope: lone, session: await refreshAccessToken(origin, loner.session, lone) });
    drivers.push(atLone);
    const deleted = await atLone.client.scopes.delete(`${lone}.crm`);
    assert.ok(deleted.affected.some((a) => a.instanceName === `${lone}.crm`), 'the galaxy must be deleted');
    await reaccept();
    {
      const { op } = await acceptance(stack, lone, 'already-accepted', previous);
      assert.deepEqual(await wakesOf(stack, op, []), [],
        'a re-accept after its galaxy is deleted must wake nothing');
    }
    console.error(`  ✓ limb 5 — a re-accept woke ${lone}.crm while it stood, and nothing once deleted`);

    // ── 6. The http origin orders nothing ───────────────────────────────────────────────────────
    // A local stack's origin is http; a deployed target's is https, where ordering is the point.
    if (process.env.HARNESS_TARGET_URL === undefined) {
      const all = await waitForDebugLines(stack, () => true, 'any line');
      assert.deepEqual(all.filter((l) => l.namespace === 'nebula.Galaxy.certificate').map((l) => l.message), [],
        'a local Galaxy must make no certificate call');
      console.error('  ✓ limb 6 — the http origin ordered nothing');
    } else {
      console.error('  · limb 6 — an http origin ordering nothing: a local stack only, since a deployed origin is https');
    }
  } finally {
    for (const d of drivers) d.dispose();
  }
}
