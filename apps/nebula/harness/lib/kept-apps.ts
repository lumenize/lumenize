/**
 * The apps a deployed run keeps, and the lease that hands one to a scenario reset to a fresh claim.
 * `kept-app-names.ts` says why they exist and what they are called.
 *
 * A kept app is claimed once through the real signup, `provisionAndLogin`, and on a later run the
 * same call finds the account claimed and signs its owner in instead. A lease then resets the app as
 * its owner: `Galaxy.resetToClaimed`, which only the test target enables, then the plane's
 * `resetDevData` on its `.dev` Star, then the names the claim's page writes. The reset is the one
 * step here that production does not take; `test/test-apps/baseline/galaxy-reset.test.ts` proves a
 * reset Galaxy holds what a fresh claim holds, which is what keeps it from being a fixture built wrong.
 *
 * A local stack keeps nothing: each boot has empty storage and orders no pack, so a lease there is
 * the fresh `test-` app the scenario always claimed.
 */
import assert from 'node:assert/strict';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import { DEFAULT_CHAT_ID, MESSAGES_NODE_ID } from '@lumenize/nebula/client';
import type { Galaxy, Star } from '@lumenize/nebula';
import type { DevStack } from './harness';
import { connectDriver, scopeUrlOf, waitForHost } from './harness';
import { testSlug, isStaleTestAccount, type AccountSweepApi } from './test-scopes';
import {
  keptAppNames, keptNamesOf, isKeptAccount, isRetiredKeptAccount, staleTenantStars, type KeptIndex, type KeptAppNames,
} from './kept-app-names';
import { isFinalStatus } from '../../src/certificate';
import {
  claimedUniverses, provisionAndLogin, refreshAccessToken, nameAccountAndApp, nameOfSlug, homeSummary, refreshCookie,
} from '../../test/lib/email-login';

/** The env var through which `drive.ts` hands a child the pool index it leases. */
export const LEASE_ENV = 'HARNESS_LEASE';

/** How long a lease waits for a kept app's pack that is still being validated. */
const PENDING_PACK_WAIT_MS = 10 * 60_000;
const PENDING_PACK_POLL_MS = 15_000;

/** An app a scenario works in, and the address that owns it. */
export interface ScenarioApp {
  galaxy: string;
  ownerEmail: string;
  /** Whether it is a kept app reset for this scenario, rather than one claimed fresh. */
  leased: boolean;
}

/**
 * The kept app at `index` on the deployed `stack`, claimed now if no run has claimed it, and its
 * owner signed in. Resolves once the app's host answers, so a first claim waits out its pack.
 */
export async function keptApp(
  stack: Pick<DevStack, 'baseUrl' | 'origin'>, index: KeptIndex, testToken: string,
): Promise<KeptAppNames & { session: Awaited<ReturnType<typeof provisionAndLogin>>['session'] }> {
  const names = keptAppNames(index);
  const { session } = await provisionAndLogin({
    baseUrl: stack.baseUrl, scope: names.galaxy, email: names.ownerEmail, testToken,
  });
  // The target's, not this scenario's: no scenario's cleanup deletes it.
  const mine = claimedUniverses.findIndex((c) => c.universe === names.universe);
  if (mine >= 0) claimedUniverses.splice(mine, 1);
  await waitForHost(scopeUrlOf(stack, names.galaxy));
  return { ...names, session };
}

/**
 * The app a scenario that needs a Galaxy of its own works in. On a deployed run that hands this
 * process a lease, it is the pool's app at that index, reset to a fresh claim. Anywhere else it is a
 * fresh `test-{label}….{appSlug}` app and a fresh owner address, which the scenario claims as it
 * always has, by its first login.
 */
export async function scenarioApp(
  stack: DevStack, label: string, testToken: string, appSlug = 'app',
): Promise<ScenarioApp> {
  const lease = process.env[LEASE_ENV];
  if (!process.env.HARNESS_TARGET_URL || lease === undefined) {
    return { galaxy: `${testSlug(label)}.${appSlug}`, ownerEmail: uniqueTestEmail(), leased: false };
  }
  const index = Number(lease);
  const app = await resetKeptApp(stack, index, testToken);
  console.log(`[harness] leased ${app.galaxy}, reset to a fresh claim`);
  return { galaxy: app.galaxy, ownerEmail: app.ownerEmail, leased: true };
}

/** The file a lease writes before the reset and reads after it, which a reset must take away. */
const RESET_MARKER = 'lease-marker.txt';

/**
 * Reset the kept app at `index` to what a fresh claim leaves, as its owner. A pack still being
 * validated is waited for, since the reset drops the job that polls it. A pack that ended in any
 * other final status is never ordered again, so the app is deleted, which deletes the pack, and
 * claimed afresh.
 */
async function resetKeptApp(stack: DevStack, index: number, testToken: string): Promise<KeptAppNames> {
  const origin = stack.baseUrl.replace(/\/$/, '');
  const deadline = Date.now() + PENDING_PACK_WAIT_MS;
  for (let retired = false; ;) {
    const app = await keptApp(stack, index, testToken);
    const galaxySession = await refreshAccessToken(origin, app.session, app.galaxy);
    const owner = await connectDriver(stack, { scope: app.galaxy, session: galaxySession });
    let refusal: string | undefined;
    try {
      // A file the reset must take away, so the read after it can tell a reset Galaxy from one
      // whose last lease only left nothing behind.
      await owner.client.lmz.callAsync('GALAXY', app.galaxy,
        owner.client.ctn<Galaxy>().writeSource(RESET_MARKER, 'written before a reset'), { timeoutMs: 30_000 });
      // The abort that ends the reset rejects this call, so a rejection naming no refusal is not
      // trusted on its own: the marker's absence, read below, is what shows the reset ran.
      await owner.client.lmz.callAsync('GALAXY', app.galaxy, owner.client.ctn<Galaxy>().resetToClaimed(), { timeoutMs: 10_000 })
        .catch((e: Error) => { if (/resetToClaimed:/.test(e.message)) refusal = e.message; });
    } finally {
      owner.dispose();
    }
    // The Galaxy names a pack it has not ordered yet `not ordered yet`, which is in progress too.
    const status = refusal && /certificate pack is (.+?), and a reset/.exec(refusal)?.[1];
    if (refusal && !status) throw new Error(`the kept app ${app.galaxy} refused its reset: ${refusal}`);
    const inProgress = status !== undefined && (status === 'not ordered yet' || !isFinalStatus(status));
    if (inProgress && Date.now() < deadline) {
      console.log(`[harness] ${app.galaxy}'s pack is ${status}; waiting before its reset`);
      await new Promise((r) => setTimeout(r, PENDING_PACK_POLL_MS));
      continue;
    }
    if (inProgress) throw new Error(`the kept app ${app.galaxy}'s pack is still ${status} after ${PENDING_PACK_WAIT_MS / 60_000} min`);
    if (status) {
      if (retired) throw new Error(`the kept app ${app.galaxy} was claimed afresh and its pack is ${status} again`);
      console.log(`[harness] ${app.galaxy}'s pack ended ${status}; deleting the app and claiming it again`);
      await deleteAsOwner(stack, app.universe, app.session);
      retired = true;
      continue;
    }
    await finishReset(stack, app);
    return app;
  }
}

/** The `.dev` Star's data, the names the claim's page writes, and a read that the reset held. */
async function finishReset(
  stack: DevStack, app: KeptAppNames & { session: Awaited<ReturnType<typeof provisionAndLogin>>['session'] },
): Promise<void> {
  const origin = stack.baseUrl.replace(/\/$/, '');
  const dev = `${app.galaxy}.dev`;
  const devOwner = await connectDriver(stack, { scope: dev, session: await refreshAccessToken(origin, app.session, dev) });
  try {
    await devOwner.client.lmz.callAsync('STAR', dev, devOwner.client.ctn<Star>().resources.resetDevData(), { timeoutMs: 30_000 });
  } finally {
    devOwner.dispose();
  }
  const universeSession = await refreshAccessToken(origin, app.session, app.universe);
  const appSlug = app.galaxy.split('.')[1]!;
  await nameAccountAndApp({
    baseUrl: origin, accessToken: universeSession.accessToken, sub: universeSession.sub, universe: app.universe,
    account: nameOfSlug(app.universe), app: { slug: appSlug, name: nameOfSlug(appSlug) },
  });
  const owner = await connectDriver(stack, { scope: app.galaxy, session: await refreshAccessToken(origin, app.session, app.galaxy) });
  try {
    using thread = owner.client.resources.subscribeCurrent({
      typeName: 'Message', nodeId: MESSAGES_NODE_ID, filter: { 'value.chat': DEFAULT_CHAT_ID },
    });
    await thread.ready;
    assert.deepEqual(thread.resourceIds, [], `${app.galaxy}'s thread still holds posts after its reset`);
    const seed = await owner.client.lmz.callAsync('GALAXY', app.galaxy, owner.client.ctn<Galaxy>().readSource('index.html'));
    assert.ok(typeof seed === 'string' && seed.length > 0, `${app.galaxy} holds no scaffold after its reset`);
    const markerKept = await owner.client.lmz.callAsync('GALAXY', app.galaxy, owner.client.ctn<Galaxy>().readSource(RESET_MARKER))
      .then(() => true, () => false);
    assert.equal(markerKept, false, `${app.galaxy} still holds the file written before its reset, so the reset did not run`);
  } finally {
    owner.dispose();
  }
}

/**
 * Delete `scope` as its owner, from `page`, the scope's own page unless named, so dominion is read
 * from a host above it. Deleting an account deletes each app's pack.
 */
export async function deleteAsOwner(
  stack: Pick<DevStack, 'baseUrl' | 'origin'>, scope: string,
  session: Awaited<ReturnType<typeof provisionAndLogin>>['session'], page = scope,
): Promise<void> {
  const origin = stack.baseUrl.replace(/\/$/, '');
  const owner = await connectDriver(stack, { scope: page, session: await refreshAccessToken(origin, session, page) });
  try {
    // On the deleted scope's own page the socket closes before the answer arrives.
    await owner.client.scopes.delete(scope).catch((e: Error) => { if (e.name !== 'HostDeletedError') throw e; });
  } finally {
    owner.dispose();
  }
}

/**
 * At a deployed sweep's start, before any scenario: delete every earlier generation's kept account
 * through the superuser, and, as each current kept app's owner, the tenant Stars beneath it that a
 * run founded more than two days ago. Each deletion is the real one, so a retired app's pack goes
 * with it, and a tenant Star orders none. Never throws: each outcome is reported.
 */
export async function sweepKeptApps(
  stack: Pick<DevStack, 'baseUrl' | 'origin'>, testToken: string, accounts: AccountSweepApi,
  report: (line: string) => void, now = new Date(),
): Promise<void> {
  let universes: string[];
  try {
    universes = await accounts.list();
  } catch (e) {
    report(`could not list accounts for the kept-app sweep: ${(e as Error).message}`);
    return;
  }
  for (const universe of universes.filter((u) => isRetiredKeptAccount(u))) {
    try {
      await accounts.delete(universe);
      report(`deleted retired kept account ${universe}`);
    } catch (e) {
      report(`could not delete retired kept account ${universe}: ${(e as Error).message}`);
    }
  }
  const origin = stack.baseUrl.replace(/\/$/, '');
  for (const universe of universes.filter((u) => isKeptAccount(u))) {
    const names = keptNamesOf(universe);
    try {
      const { session } = await provisionAndLogin({ baseUrl: origin, scope: universe, email: names.ownerEmail, testToken });
      const tried = new Set<string>();
      for (;;) {
        const res = await homeSummary(origin, refreshCookie(universe, session.refreshToken));
        if (!res.ok) throw new Error(`home-summary ${res.status}`);
        const stale = staleTenantStars(names.galaxy, starsBeneath(await res.json(), names.galaxy),
          (label) => isStaleTestAccount(label, now)).filter((star) => !tried.has(star));
        if (stale.length === 0) break;
        for (const star of stale) {
          tried.add(star);
          try {
            await deleteAsOwner(stack, star, session, universe);
            report(`deleted stale tenant Star ${star}`);
          } catch (e) {
            report(`could not delete stale tenant Star ${star}: ${(e as Error).message}`);
          }
        }
      }
    } catch (e) {
      report(`could not sweep the tenant Stars beneath ${names.galaxy}: ${(e as Error).message}`);
    }
  }
}

/** The scopes Home lists directly beneath `galaxy`, from its answer to the galaxy's owner. */
function starsBeneath(summary: unknown, galaxy: string): string[] {
  type Node = { scope: string; children?: Node[] };
  const { groups } = summary as { groups: { summary: { emails?: { memberships?: Node[] }[] } }[] };
  const found: string[] = [];
  const walk = (node: Node): void => {
    if (node.scope === galaxy) found.push(...(node.children ?? []).map((c) => c.scope));
    else for (const child of node.children ?? []) walk(child);
  };
  for (const g of groups) for (const e of g.summary.emails ?? []) for (const m of e.memberships ?? []) walk(m);
  return found;
}
