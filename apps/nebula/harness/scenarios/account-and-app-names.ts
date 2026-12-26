/**
 * **The account's name and the app's are read by anyone who can open a page beneath them, and
 * written only where the tree at their own mesh node allows it — on a real stack, by real people.**
 *
 * Every tree holds a node slugged `about` beneath the root, which grants `anyone` `read`, and one
 * `_About` on it at `ABOUT_ID`. The Universe now holds a plane of its own, so the account has one
 * too. The owner claims a fresh account and its app by a real login. Everyone else joins by a real
 * email: a Galaxy admin by a scope invite from the account's page, a collaborator by the node
 * invite to the conversation, and a tenant's founder by claiming a Star of their own.
 *
 *  1. **The account's page sends the chat ontology's version to the Universe, and `client.at`
 *     answers there.** The owner writes the account's name on the account's page, and a one-time
 *     read through `client.at('universe')` from the app's page resolves with it. The owner names
 *     the app on the app's page. Mutations: take the Universe's door off, and the read rejects;
 *     give the Universe a row of its own, and its version is no longer the one the page sends.
 *  2. **A collaborator reads the account's name, and a tenant's founder reads the app's, with no
 *     grant of their own** in either tree. Mutation: create `about` with no grant, and both reads
 *     are refused.
 *  3. **A Galaxy admin cannot change the account's `_About`, and neither can the account's founder
 *     from the app's host**, each refusal matched by message and fate. The founder's `authScope`
 *     covers the account while their token's `aud` does not, which the Galaxy admin's case cannot
 *     show. Mutations: let an update pass on passage, and the Galaxy admin's lands; read `authScope`
 *     in the tree's dominion check, and the founder's lands.
 *  4. **A collaborator on the `.dev` Star's host is refused an update of the app's `_About`, and lands
 *     it once the owner grants them `write` at `about`.** The call carries no version and goes up
 *     to the Galaxy, and the refusal is the permission fate naming the `about` node. Mutation:
 *     let an update pass on passage, and the first one lands.
 *  5. **The collaborator still reads the name after the owner renames the `about` node.**
 *     Mutation: find the Resource through the node slugged `about`, and the read finds nothing.
 *
 * Each limb keeps its failure under its name, so a red one hides none after it.
 *
 * `needsContainer = false`: auth, the tree and platform types only, never a build. The plane's
 * construction-time halves (a tree gaining the node, a deleted node brought back, an app's node
 * already holding the slug) need a construction on cue, so they are lane tests in
 * `packages/resources/test/host-builds-its-tree.test.ts`.
 */
import assert from 'node:assert/strict';
import { Browser } from '@lumenize/testing';
import { waitForEmail, uniqueTestEmail } from '@lumenize/email-test/client';
import { parseJwtUnsafe } from '@lumenize/crypto';
import { ABOUT_ID, ABOUT_NODE_ID, ANYONE } from '@lumenize/resources/client';
import type { NodeInviteAck, OrgNodes } from '@lumenize/resources';
import { CHAT_MESSAGE_ONTOLOGY_VERSION, COLLABORATOR_GRANTS } from '@lumenize/nebula/client';
import type { Galaxy } from '@lumenize/nebula';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar } from '../lib/harness';
import { testSlug } from '../lib/test-scopes';
import {
  acceptInviteAndLogin, consumeLink, provisionAndLogin, provisionStarAdmin, refreshAccessToken,
  refreshTokenForScope, setCookieHeaders,
} from '../../test/lib/email-login';

export const needsContainer = false;

const APP = `${testSlug('names')}.app`;
const [UNIVERSE] = APP.split('.');
const DEV = `${APP}.dev`;
const TENANT = `${APP}.${testSlug('ten')}`;

type Tier = 'universe' | 'galaxy';
type Session = { accessToken: string; sub: string };

/** The `href` of the magic link an email carries. */
function linkIn(mail: { html?: string }): string {
  const href = /href="([^"]*\/auth\/magic-link\?token=[^"]*)"/.exec(mail.html ?? '')?.[1];
  assert.ok(href, 'the email carried no magic link');
  return href.replace(/&amp;/g, '&');
}

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const origin = stack.baseUrl.replace(/\/$/, '');
  const drivers: Driver[] = [];
  const failures: string[] = [];
  const limb = async (name: string, checks: () => Promise<void>) => {
    try {
      await checks();
      console.error(`  ✓ ${name}`);
    } catch (e) {
      failures.push(`${name}: ${(e as Error).message}`);
      console.error(`  ✗ ${name}: ${(e as Error).message}`);
    }
  };
  const connect = async (scope: string, session: Session, ontologyVersion?: string): Promise<Driver> => {
    const driver = await connectDriver(stack, { scope, session, ...(ontologyVersion ? { ontologyVersion } : {}) });
    drivers.push(driver);
    return driver;
  };
  /** The name on the `_About` at `tier`, read once through `client.at`, as a page reads it. */
  const nameAt = async (driver: Driver, tier: Tier): Promise<unknown> =>
    ((await driver.client.at(tier).resources.read('_About', ABOUT_ID))?.value as { name?: string } | undefined)?.name;
  /** An update of a name on the `_About` at `tier`, through `client.at`, from the version it read. */
  const updateNameAt = async (driver: Driver, tier: Tier, name: string): Promise<unknown> => {
    const current = await driver.client.at(tier).resources.read('_About', ABOUT_ID);
    assert.ok(current, `the _About at the ${tier} must exist for an update`);
    return driver.client.at(tier).resources.transaction({
      [ABOUT_ID]: { op: 'update', typeName: '_About', ifUnchangedSince: current.meta.validFrom, value: { name } },
    });
  };
  /** The error a refused update rejected with, or a failure naming who should have been refused. */
  const refusedUpdate = async (driver: Driver, tier: Tier, name: string, who: string): Promise<Error & { resources?: Record<string, unknown> }> => {
    const outcome = await updateNameAt(driver, tier, name).then(() => undefined, (error: Error) => error);
    assert.ok(outcome, `${who} must be refused an update of the ${tier}'s _About, and it landed`);
    return outcome;
  };
  const deniedAtAbout = (error: Error & { resources?: Record<string, unknown> }, who: string) => {
    assert.equal(`${error.name}: ${error.message}`, 'TransactionRefusedError: You do not have permission to make this change.', `${who} was refused as: ${error.name}: ${error.message}`);
    assert.deepEqual(error.resources?.[ABOUT_ID], { kind: 'permission-denied', nodeId: ABOUT_NODE_ID, permission: 'write' }, `${who}'s refusal must name write at the about node`);
  };
  const grantsNaming = (tree: OrgNodes, sub: string) =>
    Object.entries(tree).filter(([, node]) => Object.hasOwn(node.value.grants, sub)).map(([id]) => id);

  try {
    // The owner's one real login claims the account and the app.
    const ownerEmail = uniqueTestEmail();
    const owner = await provisionAndLogin({ baseUrl: origin, scope: APP, testToken, email: ownerEmail, names: false });
    const onAccount = await refreshAccessToken(origin, owner.session, UNIVERSE);
    const accountPage = await connect(UNIVERSE, onAccount, CHAT_MESSAGE_ONTOLOGY_VERSION);
    const ownerOnApp = await connect(APP, await refreshAccessToken(origin, owner.session, APP), CHAT_MESSAGE_ONTOLOGY_VERSION);

    // A Galaxy admin, by a scope invite from the account's page, followed as sent.
    const adminEmail = uniqueTestEmail();
    const adminBrowser = new Browser();
    const adminWaiter = waitForEmail({ testToken, instance: APP, to: adminEmail, timeout: 60_000 });
    let galaxyAdmin: Session;
    try {
      const summary = await accountPage.client.invite(APP, [{ email: adminEmail, scopeAdmin: true }]);
      assert.equal(summary.errors.length, 0, `the Galaxy admin's invite failed: ${JSON.stringify(summary.errors)}`);
      const { refreshToken } = await acceptInviteAndLogin({
        baseUrl: origin, inviteLink: linkIn(await adminWaiter.emailPromise), scope: APP, fetchImpl: adminBrowser.fetch,
      });
      galaxyAdmin = await refreshAccessToken(origin, { refreshToken, authScope: APP }, APP, adminBrowser.fetch);
    } finally {
      adminWaiter.cleanup();
    }

    // A collaborator, by the node invite to the conversation, followed as sent.
    const collaboratorEmail = uniqueTestEmail();
    const collaboratorWaiter = waitForEmail({ testToken, instance: APP, to: collaboratorEmail, timeout: 60_000 });
    let cookies: string[];
    try {
      const ack = await ownerOnApp.client.lmz.callAsync('GALAXY', APP,
        ownerOnApp.client.ctn<Galaxy>().resources.invite(CHAT_MESSAGE_ONTOLOGY_VERSION, [{ email: collaboratorEmail, grants: COLLABORATOR_GRANTS }])) as NodeInviteAck;
      assert.deepEqual(ack, { accepted: 1, errors: [] }, `the collaborator's invite ack: ${JSON.stringify(ack)}`);
      cookies = setCookieHeaders(await consumeLink(linkIn(await collaboratorWaiter.emailPromise), fetch, { nickname: 'Collaborator' }));
    } finally {
      collaboratorWaiter.cleanup();
    }
    const appCookie = refreshTokenForScope(cookies, APP);
    const devCookie = refreshTokenForScope(cookies, DEV);
    assert.ok(appCookie && devCookie, 'the acceptance must set a cookie for the app and one for .dev');
    const collaboratorOnApp = await refreshAccessToken(origin, { refreshToken: appCookie, authScope: APP }, APP, fetch);
    const collaboratorOnDev = await refreshAccessToken(origin, { refreshToken: devCookie, authScope: DEV }, DEV, fetch);

    // A tenant's founder: a stranger to the app, who claims a Star of their own beneath it.
    const tenantFounder = await provisionStarAdmin({ baseUrl: origin, testToken, scope: TENANT, ownerEmail, names: false });

    // The shapes the limbs rest on, asserted: who is an admin where, and the founder's split token.
    const claimsOf = (token: string) => parseJwtUnsafe(token)!.payload as unknown as { aud: string; access: { authScope: string; scopeAdmin?: boolean } };
    assert.deepEqual(claimsOf(galaxyAdmin.accessToken).access, { authScope: APP, scopeAdmin: true }, 'the Galaxy admin must hold an admin membership at the app');

    await limb('limb 1 — the account\'s page wrote the account\'s name, and the app\'s page read it through client.at(\'universe\')', async () => {
      assert.deepEqual((await accountPage.client.resources.read('_About', ABOUT_ID))?.value, {}, 'the account\'s _About must start empty');
      await updateNameAt(accountPage, 'universe', 'Acme');
      assert.equal(await nameAt(ownerOnApp, 'universe'), 'Acme', 'the app\'s page must read the account\'s name');
      await updateNameAt(ownerOnApp, 'galaxy', 'Customer Tracker');
      assert.equal(await nameAt(ownerOnApp, 'galaxy'), 'Customer Tracker', 'the app\'s page must read the app\'s name');
    });

    await limb('limb 2 — a collaborator read the account\'s name and a tenant\'s founder the app\'s, with no grant of their own', async () => {
      const collaborator = await connect(APP, collaboratorOnApp);
      assert.equal(await nameAt(collaborator, 'universe'), 'Acme', 'the collaborator must read the account\'s name from the app\'s page');
      const tenant = await connect(TENANT, tenantFounder);
      assert.equal(await nameAt(tenant, 'galaxy'), 'Customer Tracker', 'the tenant\'s founder must read the app\'s name from their Star\'s page');
      const accountTree = await accountPage.client.orgTree.getState();
      const appTree = await ownerOnApp.client.orgTree.getState();
      assert.deepEqual(grantsNaming(accountTree, collaboratorOnApp.sub), [], 'the collaborator must hold no grant in the account\'s tree');
      assert.deepEqual(grantsNaming(appTree, tenantFounder.sub), [], 'the tenant\'s founder must hold no grant in the app\'s tree');
      assert.deepEqual(accountTree[ABOUT_NODE_ID]?.value.grants, { [ANYONE]: { permission: 'read' } }, 'the account\'s about node must grant anyone read');
    });

    await limb('limb 3 — a Galaxy admin and the account\'s founder on the app\'s host were each refused an update of the account\'s _About', async () => {
      const admin = await connect(APP, galaxyAdmin);
      deniedAtAbout(await refusedUpdate(admin, 'universe', 'Admin was here', 'the Galaxy admin'), 'the Galaxy admin');
      const onApp = claimsOf((await refreshAccessToken(origin, owner.session, APP)).accessToken);
      assert.deepEqual([onApp.aud, onApp.access.authScope, onApp.access.scopeAdmin], [APP, UNIVERSE, true],
        'the founder\'s token on the app\'s host must rest on the account\'s admin membership, with the app as its aud');
      deniedAtAbout(await refusedUpdate(ownerOnApp, 'universe', 'Founder was here', 'the account\'s founder on the app\'s host'), 'the account\'s founder on the app\'s host');
      assert.equal(await nameAt(accountPage, 'universe'), 'Acme', 'the account\'s name must be unchanged');
    });

    await limb('limb 4 — a collaborator on .dev\'s host was refused an update of the app\'s _About, and landed it once granted write at about', async () => {
      const collaborator = await connect(DEV, collaboratorOnDev);
      deniedAtAbout(await refusedUpdate(collaborator, 'galaxy', 'Deal Desk', 'the collaborator before the grant'), 'the collaborator before the grant');
      await ownerOnApp.client.orgTree.setPermission(ABOUT_NODE_ID, collaboratorOnDev.sub, 'write');
      await updateNameAt(collaborator, 'galaxy', 'Deal Desk');
      assert.equal(await nameAt(ownerOnApp, 'galaxy'), 'Deal Desk', 'the owner must read the collaborator\'s name for the app');
    });

    await limb('limb 5 — the collaborator still read the app\'s name after the owner renamed the about node', async () => {
      const collaborator = await connect(DEV, collaboratorOnDev);
      await ownerOnApp.client.orgTree.renameNode(ABOUT_NODE_ID, 'about-us');
      const slugs = Object.values(await collaborator.client.at('galaxy').orgTree.getState()).map((node) => node.value.slug);
      assert.ok(slugs.includes('about-us') && !slugs.includes('about'), `the rename must have landed: ${JSON.stringify(slugs)}`);
      const renamed = await nameAt(collaborator, 'galaxy');
      assert.equal(renamed, 'Deal Desk', 'the collaborator must read the app\'s name by the Resource\'s id after the rename');
    });
  } finally {
    for (const driver of drivers) driver.dispose();
  }
  if (failures.length > 0) throw new Error(`${failures.length} limb(s) failed:\n  ${failures.join('\n  ')}`);
}
