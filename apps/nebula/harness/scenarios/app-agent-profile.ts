/**
 * **An app's agent has a Profile of its own, which the app's admin names and nobody else can — on a
 * running stack, with real people.**
 *
 * The agent of the app `acme.groceries` is `agent:acme.groceries`, and its Profile is named by that
 * id. It is written with the name "Agent" when the app comes to be, and cleared when the app is
 * deleted (`scope-lifecycle-hooks.ts`). Jennifer signs up, which brings her account and its first
 * app. Sally is a member of that app's `.dev` Star, and Austen a collaborator in its chat.
 *
 *  1. **Sally reads the name "Agent" in the app Jennifer's account came with, and so does she in a
 *     second one Jennifer creates from her account's page.** *Reds, for the first app alone, if
 *     only `createGalaxy` writes the name.*
 *  2. **Jennifer renames it "Basil" on the app's Galaxy page, and Sally's page hears it,** having
 *     subscribed before. *Reds if an app's admin is judged by the Registry, which holds no
 *     membership for an agent.*
 *  3. **Jennifer's own call from her page of the `.dev` Star is refused, and so is Austen's from the
 *     Galaxy's page.** Each is the call limb 2 made, and a read afterward still answers "Basil".
 *     *The first reds if dominion is read from `authScope`, the second if any member of the app may
 *     make the change.*
 *  4. **A tenant Star's deletion leaves the name and a picture as they were.** *Reds if any target of
 *     a teardown clears the Profile, and not the app's Galaxy alone.*
 *  5. **The app's deletion clears both, and builds none of its Stars again.** Sally's page was
 *     subscribed, and its row names the `.dev` Star, which a push would construct empty. *Reds if the
 *     Profile is left as it was, or if clearing it tells its subscribers.*
 *  6. **The app is claimed again, and its agent is "Agent" with no picture.** *Reds if a deletion
 *     leaves the picture and a creation writes only the name.*
 *
 * It claims an app of its own, since a leased app's reset leaves the agent's Profile alone.
 * `needsContainer = false`.
 */
import assert from 'node:assert/strict';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import type { Profile, ProfilePatch, ProfilePublicFields } from '@lumenize/mesh/auth/profile';
import type { NodeInviteAck } from '@lumenize/resources';
import { CHAT_MESSAGE_ONTOLOGY_VERSION, COLLABORATOR_GRANTS } from '@lumenize/nebula/client';
import type { Galaxy } from '@lumenize/nebula';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar } from '../lib/harness';
import { joinByEmail } from '../lib/join-by-email';
import { limbs } from '../lib/limbs';
import { debugLines, loggedAfter, settleForAbsence, waitForDebugLines, type DebugLine } from '../lib/stdio';
import { testSlug } from '../lib/test-scopes';
import { until } from '../lib/until';
import { foundTenantStar, provisionAndLogin, refreshAccessToken } from '../../test/lib/email-login';

/** Auth, the scope hooks and the Profile, never a build, so the boot skips Docker. */
export const needsContainer = false;
export const bootVars = { DEBUG: 'nebula.Star.onStart,nebula.scope.teardown,nebula-auth.facade.executeScopeDeletion' };

const agentOf = (app: string) => `agent:${app}`;

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const origin = stack.baseUrl.replace(/\/$/, '');
  const { limb, finish } = limbs();
  const drivers: Driver[] = [];
  const open = async (opts: Parameters<typeof connectDriver>[1]): Promise<Driver> => {
    const driver = await connectDriver(stack, opts);
    drivers.push(driver);
    return driver;
  };

  const account = testSlug('agent');
  const app = `${account}.groceries`;
  const second = `${account}.chores`;
  const dev = `${app}.dev`;
  const tenant = `${app}.t1`;

  const read = async (driver: Driver, profileId: string): Promise<ProfilePublicFields> =>
    (await driver.client.lmz.callAsync('PROFILE', profileId, driver.client.ctn<Profile>().read())).value;
  const patch = (driver: Driver, changes: ProfilePatch): Promise<void> =>
    driver.client.lmz.callAsync('PROFILE', agentOf(app), driver.client.ctn<Profile>().patchProfile(changes));
  const join = async (scope: string, nickname: string, invite: (email: string) => Promise<unknown>): Promise<Driver> =>
    open({ scope, session: await joinByEmail(stack, testToken, scope, nickname, invite) });

  try {
    const { session } = await provisionAndLogin({ baseUrl: origin, scope: app, email: uniqueTestEmail(), testToken, nickname: 'Jennifer' });
    /** Jennifer, on the page of `scope`: her one membership, at the account, refreshed there. */
    const jenniferOn = async (scope: string) => open({ scope, session: await refreshAccessToken(origin, session, scope) });
    const onAccount = await jenniferOn(account);
    const onGalaxy = await jenniferOn(app);
    const onDev = await jenniferOn(dev);

    const sally = await join(dev, 'Sally', (email) => onDev.client.invite(dev, [{ email }]));
    const austen = await join(app, 'Austen', async (email) => {
      const ack = await onGalaxy.client.lmz.callAsync('GALAXY', app, onGalaxy.client.ctn<Galaxy>().resources
        .invite(CHAT_MESSAGE_ONTOLOGY_VERSION, [{ email, grants: COLLABORATOR_GRANTS }])) as NodeInviteAck;
      assert.deepEqual(ack, { accepted: 1, errors: [] }, `invite ack: ${JSON.stringify(ack)}`);
    });

    await limb('limb 1 — each app\'s agent is called "Agent" as soon as the app exists', async () => {
      assert.deepEqual(await read(sally, agentOf(app)), { name: 'Agent' }, 'the agent of the app the account came with');
      await onAccount.client.scopes.createGalaxy(account, 'chores');
      assert.deepEqual(await read(sally, agentOf(second)), { name: 'Agent' }, 'the agent of the second app');
    });

    const heard: Array<string | undefined> = [];
    await limb('limb 2 — Jennifer renames it on the Galaxy\'s page, and Sally\'s page hears it', async () => {
      sally.client.onProfileUpdate((profileId, snapshot) => {
        if (profileId === agentOf(app)) heard.push((snapshot.value as ProfilePublicFields).name);
      });
      const first = await sally.client.subscribeProfile(agentOf(app)).snapshot;
      assert.deepEqual(first.value, { name: 'Agent' }, 'what Sally\'s page showed before');
      await patch(onGalaxy, { name: 'Basil' });
      await until(() => heard, (names) => names.includes('Basil'), 'Sally\'s page to hear "Basil"');
    });

    await limb('limb 3 — neither Jennifer\'s .dev page nor a collaborator may rename it', async () => {
      const refused = new RegExp(`Forbidden: .*dominion over ${app.replace('.', '\\.')}`);
      await assert.rejects(patch(onDev, { name: 'Mallory' }), refused, 'Jennifer\'s call from the .dev Star\'s page');
      await assert.rejects(patch(austen, { name: 'Mallory' }), refused, 'the collaborator\'s call from the Galaxy\'s page');
      assert.deepEqual(await read(sally, agentOf(app)), { name: 'Basil' }, 'the name after both refusals');
    });

    const picture = 'https://lumenize.com/img/logo.svg';
    await limb('limb 4 — a tenant Star\'s deletion leaves the name and the picture', async () => {
      assert.ok(await foundTenantStar({ baseUrl: origin, star: tenant, testToken }), `${tenant} could not be founded`);
      await patch(onGalaxy, { picture });
      await onAccount.client.scopes.delete(tenant);
      assert.deepEqual(await read(sally, agentOf(app)), { name: 'Basil', picture }, 'the agent after the tenant Star went');
    });

    await limb('limb 5 — the app\'s deletion clears both, and builds none of its Stars again', async () => {
      await onAccount.client.scopes.delete(app);
      assert.deepEqual(await read(onAccount, agentOf(app)), {}, 'the agent of a deleted app');

      const deletionOf = (all: DebugLine[], target: string) => all.find((line) => line.namespace === 'nebula-auth.facade.executeScopeDeletion'
        && line.message === 'deleted' && line.data.target === target);
      // The facade logs its own line once every wipe is done, and a push would arrive before that.
      const wipeOf = (all: DebugLine[]) => all.find((line) => line.namespace === 'nebula.scope.teardown'
        && line.message === 'tearing down' && line.data.instanceName === dev && line.data.cause === 'deletion');
      const starts = (all: DebugLine[]) => all.filter((line) => line.namespace === 'nebula.Star.onStart' && line.data.name === dev);
      // A Star's start before the deletion shows that a later one would be seen.
      await waitForDebugLines(stack, (all) => {
        const wiped = wipeOf(all);
        return wiped !== undefined && starts(all).some((start) => loggedAfter(wiped, start));
      }, 'the .dev Star\'s own wipe, and a start of it before that');
      // The second app's deletion logs after any push the first one's made, so it is the barrier.
      await onAccount.client.scopes.delete(second);
      await waitForDebugLines(stack, (all) => deletionOf(all, second) !== undefined,
        'the second app\'s deletion');
      await settleForAbsence();
      const all = debugLines(stack.logs());
      const rebuilt = starts(all).filter((start) => loggedAfter(start, wipeOf(all)!));
      assert.equal(rebuilt.length, 0, `${dev} must not start again once it was wiped`);
    });

    await limb('limb 6 — the app claimed again has an agent called "Agent", with no picture', async () => {
      await onAccount.client.scopes.createGalaxy(account, 'groceries');
      assert.deepEqual(await read(onAccount, agentOf(app)), { name: 'Agent' }, 'the agent of the app\'s second life');
    });
    finish();
  } finally {
    for (const driver of drivers.reverse()) driver.dispose();
  }
}
