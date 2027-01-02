/**
 * **Studio shows the account's name and the app's, read through the store where they are shown, and
 * a scope with no name shows its slug — on a real stack, in real browsers, by real people.**
 *
 * The owner signs the account and its first app, `tracker`, up in a browser, takes both names off
 * again, and creates a second app, `desk`. Everyone else joins by a real email followed as sent: a collaborator
 * by the node invite to `tracker`'s conversation, a Galaxy admin of `tracker` by a scope invite, and a
 * member of the account who holds no dominion by a scope invite to the account. Each admin presses
 * Later on the form a page opens for a missing name, and each name is written through a Client, as
 * that form would write it.
 *
 *  1. **An app with no name shows its slug in all three places:** the collaborator's Studio shows
 *     `tracker` in the upper left and as the tab's title, and the owner's account page lists
 *     `tracker` and `desk`. Neither page throws while it waits for its entry. Mutation: render
 *     the name unguarded, and the page throws before its entry arrives.
 *  2. **A page open before the first name was written shows the name without a reload, and a
 *     change reaches another open page the same way.** Mutation: stop the Resource's fan-out, and
 *     the second page keeps what it had.
 *  3. **The collaborator's Studio shows the app's name large with the account's beneath, and the
 *     tab's title is the app's name.** The account's name is written while the page is open.
 *     Mutation: read the account's name with a one-time `read`, and the write does not show. The
 *     page is in Studio's typeface, loaded from Google Fonts. Deployed, that also shows the page's
 *     policy allows it. Mutation: drop the stylesheet from `index.html`, and no face loads.
 *  4. **An app's admin sees the account's name as text, with a link to the account's page.**
 *     Mutation: link to the app's own host, and the click stays in Studio.
 *  5. **The account's page shows each app's name to the account's admin, and each app's slug to a
 *     member of the account who holds no dominion.** Mutations: subscribe to the first app alone,
 *     and the admin's page shows the second app's slug; subscribe for every viewer, and the
 *     member's socket carries the Gateway's refusal.
 *  6. **A page renders a picture only when its value is a path the picture route returns.** A real
 *     upload's path shows in the collaborator's Studio. An off-site URL in `_About.picture`, and one
 *     in the owner's profile, send no request from any page. The account's is `//ab.test/{uuid}.png`,
 *     whose first ten characters are as many as `/pictures/` has. Mutations: bind the value straight
 *     to the image, and the request leaves; drop `picturePath`'s check of the prefix, and the
 *     account's picture asks `ab.test`.
 *  7. **The collaborator's Studio keeps working after the owner revokes `anyone` at `about`.** A
 *     resource subscriber sees a revoke at the resource's next update, so the owner renames the app
 *     after the revoke. The open page then shows the slug, never the new name, with no error in the
 *     console. It runs last, since the revoke ends the page's subscription. Mutation: render a
 *     refused entry unguarded, and the page throws.
 *
 * Each limb keeps its failure under its name, so a red one hides none after it.
 *
 * `needsContainer = false`: auth, platform types and Studio's shell, never a build.
 */
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { waitForEmail, uniqueTestEmail } from '@lumenize/email-test/client';
import { ABOUT_ID, ABOUT_NODE_ID, ANYONE } from '@lumenize/resources/client';
import type { NodeInviteAck } from '@lumenize/resources';
import { CHAT_MESSAGE_ONTOLOGY_VERSION, COLLABORATOR_GRANTS, StudioClient } from '@lumenize/nebula/client';
import type { Galaxy } from '@lumenize/nebula';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar } from '../lib/harness';
import { testSlug } from '../lib/test-scopes';
import { launchChromium, bootStudioVite, instrumentedPage, signUpInBrowser, answerAboutForm, type InstrumentedPage, textOf } from '../lib/browser';
import { refreshAccessToken } from '../../test/lib/email-login';

export const needsContainer = false;

const UNIVERSE = testSlug('shown');
const TRACKER = `${UNIVERSE}.tracker`;
const DESK = `${UNIVERSE}.desk`;
const COMPOSER = 'Describe a change…';
/** A host no page of ours should ever ask for. */
const OFFSITE = 'pictures.example.invalid';
/** Another, short enough that `//ab.test/` is exactly as long as the `/pictures/` prefix. */
const SHORT_OFFSITE = 'ab.test';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');

type Session = { accessToken: string; sub: string };
type Tier = 'universe' | 'galaxy';

/** The `href` of the magic link an email carries. */
function linkIn(mail: { html?: string }): string {
  const href = /href="([^"]*\/auth\/magic-link\?token=[^"]*)"/.exec(mail.html ?? '')?.[1];
  assert.ok(href, 'the email carried no magic link');
  return href.replace(/&amp;/g, '&');
}

/** Wait until `read` answers `expected`, failing with what it last answered. */
async function until(what: string, expected: unknown, read: () => Promise<unknown>, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let last: unknown;
  while (Date.now() < deadline) {
    last = await read().catch((e: Error) => `threw ${e.message}`);
    if (JSON.stringify(last) === JSON.stringify(expected)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  assert.fail(`${what}: expected ${JSON.stringify(expected)}, still ${JSON.stringify(last)} after ${timeoutMs} ms`);
}

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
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

  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  // Each client below is on the page a person would be on, vite's, so an invite it sends links there.
  const pageStack = { baseUrl: vite.viteBaseUrl, origin: stack.origin };
  const drivers: Driver[] = [];
  const connect = async (scope: string, session: Session, Client?: typeof StudioClient): Promise<Driver> => {
    const driver = await connectDriver(pageStack, { scope, session, ...(Client ? { Client } : {}) });
    drivers.push(driver);
    return driver;
  };
  /** An update on the `_About` at `tier`, through `client.at`, from the version it read. */
  const updateAbout = async (driver: Driver, tier: Tier | { bindingName: string; instanceName: string }, value: Record<string, string>) => {
    const at = driver.client.at(tier as Tier);
    const current = await at.resources.read('_About', ABOUT_ID);
    assert.ok(current, 'the _About must exist for an update');
    await at.resources.transaction({
      [ABOUT_ID]: { op: 'update', typeName: '_About', ifUnchangedSince: current.meta.validFrom, value: { ...(current.value as object), ...value } },
    });
  };
  /** Every request any page sends to an off-site host. */
  const offsite: string[] = [];
  const watch = (inst: InstrumentedPage) => {
    inst.page.context().on('request', (req) => {
      const host = new URL(req.url()).hostname;
      if (host === OFFSITE || host === SHORT_OFFSITE) offsite.push(req.url());
    });
    return inst;
  };
  /** Follow an invite's letter as sent, accept on its page, and wait to land on `scope`'s host. */
  const acceptIn = async (inst: InstrumentedPage, mail: Promise<{ html?: string }>, scope: string, nickname: string) => {
    await inst.page.goto(linkIn(await mail), { waitUntil: 'domcontentloaded' });
    await inst.page.getByTestId('consent-checkbox').check();
    await inst.page.getByTestId('consent-nickname').fill(nickname);
    await inst.page.getByTestId('consent-accept').click();
    await inst.page.waitForURL((u) => u.origin === vite.scopeUrl(scope), { timeout: 60_000 });
  };
  const studio = async (page: Page, scope: string) => {
    if (new URL(page.url()).origin !== vite.scopeUrl(scope)) await page.goto(`${vite.scopeUrl(scope)}/`, { waitUntil: 'domcontentloaded' });
    await page.getByPlaceholder(COMPOSER).waitFor({ state: 'visible', timeout: 60_000 });
  };
  const pageErrors = (inst: InstrumentedPage) => inst.consoleErrors.filter((e) => e.startsWith('pageerror:'));

  try {
    // ── The owner: the account and `tracker`, founded through the rendered sign-up ──────────────
    const ownerEmail = uniqueTestEmail();
    const o = watch(await instrumentedPage(browser));
    await signUpInBrowser(o, vite.viteBaseUrl, { universe: UNIVERSE, appSlug: 'tracker', email: ownerEmail, nickname: 'Olive', testToken, nameless: true });
    const cookie = (await o.page.context().cookies()).find((c) => c.name === `__Host-refresh-token.${UNIVERSE}`);
    assert.ok(cookie, "the owner's sign-up set no refresh cookie for the account");
    const ownerOn = (scope: string) => refreshAccessToken(stack.baseUrl, { refreshToken: cookie.value, authScope: UNIVERSE }, scope);
    const accountPage = await connect(UNIVERSE, await ownerOn(UNIVERSE));
    await accountPage.client.scopes.createGalaxy(UNIVERSE, 'desk');
    const ownerOnTracker = await connect(TRACKER, await ownerOn(TRACKER), StudioClient);

    // ── The collaborator, by the node invite to `tracker`'s conversation ────────────────────────
    const collaboratorEmail = uniqueTestEmail();
    const c = watch(await instrumentedPage(browser));
    {
      const waiter = waitForEmail({ testToken, instance: TRACKER, to: collaboratorEmail, timeout: 60_000 });
      try {
        const ack = await ownerOnTracker.client.lmz.callAsync('GALAXY', TRACKER,
          ownerOnTracker.client.ctn<Galaxy>().resources.invite(CHAT_MESSAGE_ONTOLOGY_VERSION, [{ email: collaboratorEmail, grants: COLLABORATOR_GRANTS }])) as NodeInviteAck;
        assert.deepEqual(ack, { accepted: 1, errors: [] }, `the collaborator's invite ack: ${JSON.stringify(ack)}`);
        await acceptIn(c, waiter.emailPromise, TRACKER, 'Cora');
      } finally {
        waiter.cleanup();
      }
    }

    // ── A Galaxy admin of `tracker`, and a member of the account who holds no dominion ──────────
    const adminEmail = uniqueTestEmail();
    const memberEmail = uniqueTestEmail();
    const g = watch(await instrumentedPage(browser));
    const m = watch(await instrumentedPage(browser));
    // A call the Gateway refuses for want of passage is answered down the page's socket, and the
    // store logs nothing for it, so the member's refusals are read off their frames.
    const memberRefusals: string[] = [];
    m.page.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => {
      const text = typeof payload === 'string' ? payload : Buffer.from(payload).toString('utf8');
      if (text.includes('No passage from')) memberRefusals.push(text.slice(0, 200));
    }));
    {
      const adminWaiter = waitForEmail({ testToken, instance: TRACKER, to: adminEmail, timeout: 60_000 });
      const memberWaiter = waitForEmail({ testToken, instance: UNIVERSE, to: memberEmail, timeout: 60_000 });
      try {
        const asAdmin = await accountPage.client.invite(TRACKER, [{ email: adminEmail, scopeAdmin: true }]);
        assert.deepEqual(asAdmin.errors, [], `the Galaxy admin's invite failed: ${JSON.stringify(asAdmin.errors)}`);
        const asMember = await accountPage.client.invite(UNIVERSE, [{ email: memberEmail }]);
        assert.deepEqual(asMember.errors, [], `the member's invite failed: ${JSON.stringify(asMember.errors)}`);
        await acceptIn(g, adminWaiter.emailPromise, TRACKER, 'Gale');
        await answerAboutForm(g.page, 'later');
        await acceptIn(m, memberWaiter.emailPromise, UNIVERSE, 'Milo');
      } finally {
        adminWaiter.cleanup();
        memberWaiter.cleanup();
      }
    }

    await limb('limb 1 — an app with no name showed its slug in Studio\'s upper left, as the tab\'s title and on the account\'s page', async () => {
      await studio(c.page, TRACKER);
      await until('the collaborator\'s upper left', 'tracker', () => textOf(c.page, 'studio-app-name'));
      await until('the collaborator\'s tab title', 'tracker', () => c.page.title());
      await until('the account beneath', UNIVERSE, () => textOf(c.page, 'studio-account-name'));
      await o.page.goto(`${vite.scopeUrl(UNIVERSE)}/`, { waitUntil: 'domcontentloaded' });
      await answerAboutForm(o.page, 'later');
      await until('the account page\'s list', ['desk', 'tracker'], async () =>
        (await o.page.getByTestId('universe-app-name').allTextContents()).map((t) => t.trim()).sort());
      assert.deepEqual([...pageErrors(c), ...pageErrors(o)], [], 'no page may throw while it waits for its entry');
    });

    await limb('limb 2 — a page open before the first name was written showed it without a reload, and a rename reached a second page', async () => {
      await c.page.evaluate(() => { (window as unknown as { __names?: number }).__names = 1; });
      await updateAbout(ownerOnTracker, 'galaxy', { name: 'Customer Tracker' });
      await until('the open page', 'Customer Tracker', () => textOf(c.page, 'studio-app-name'));
      assert.equal(await c.page.evaluate(() => (window as unknown as { __names?: number }).__names), 1, 'the page must show the name without a reload');
      const second = await c.page.context().newPage();
      await studio(second, TRACKER);
      await until('the second page', 'Customer Tracker', () => textOf(second, 'studio-app-name'));
      await updateAbout(ownerOnTracker, 'galaxy', { name: 'Deal Desk' });
      await until('the second page after the rename', 'Deal Desk', () => textOf(second, 'studio-app-name'));
      await until('the first page after the rename', 'Deal Desk', () => textOf(c.page, 'studio-app-name'));
      await second.close();
    });

    await limb('limb 3 — the collaborator\'s Studio showed the app\'s name large with the account\'s beneath, and the app\'s name as the tab\'s title', async () => {
      await updateAbout(accountPage, 'universe', { name: 'Acme' });
      await until('the account beneath', 'Acme', () => textOf(c.page, 'studio-account-name'));
      await until('the tab title', 'Deal Desk', () => c.page.title());
      assert.equal(await c.page.getByTestId('studio-app-name').evaluate((el) => el.tagName), 'H1', 'the app\'s name must be the heading');
      const faces = await c.page.evaluate(async () => (await document.fonts.load('600 16px "IBM Plex Sans"', 'Deal Desk')).map((f) => f.status));
      assert.deepEqual(faces, ['loaded'], 'the typeface must load from Google Fonts');
      assert.match(await c.page.evaluate(() => getComputedStyle(document.body).fontFamily), /^"?IBM Plex Sans/, 'the page must be set in the typeface');
    });

    await limb('limb 4 — an app\'s admin saw the account\'s name as text, and its link left Studio for the account\'s page', async () => {
      await studio(g.page, TRACKER);
      await until('the Galaxy admin\'s account name', 'Acme', () => textOf(g.page, 'studio-account-name'));
      const leaving = g.page.waitForURL((u) => u.origin === vite.scopeUrl(UNIVERSE), { timeout: 15_000, waitUntil: 'commit' });
      await g.page.getByTestId('studio-account-name').click();
      await leaving;
    });

    await limb('limb 5 — the account\'s page showed each app\'s name to the owner, and each app\'s slug to a member with no dominion', async () => {
      const onDesk = await connect(DESK, await ownerOn(DESK));
      await updateAbout(onDesk, 'galaxy', { name: 'Inventory' });
      await o.page.goto(`${vite.scopeUrl(UNIVERSE)}/`, { waitUntil: 'domcontentloaded' });
      await until('the owner\'s account header', 'Acme', () => textOf(o.page, 'universe-name'));
      await until('the owner\'s list', ['Deal Desk', 'Inventory'], async () =>
        (await o.page.getByTestId('universe-app-name').allTextContents()).map((t) => t.trim()).sort());
      const memberErrors = m.consoleErrors.length;
      const memberRefused = memberRefusals.length;
      await m.page.goto(`${vite.scopeUrl(UNIVERSE)}/`, { waitUntil: 'domcontentloaded' });
      await until('the member\'s account header', 'Acme', () => textOf(m.page, 'universe-name'));
      await until('the member\'s list', ['desk', 'tracker'], async () =>
        (await m.page.getByTestId('universe-app-name').allTextContents()).map((t) => t.trim()).sort());
      await new Promise((r) => setTimeout(r, 2_000));
      assert.deepEqual(memberRefusals.slice(memberRefused), [], 'the member\'s page must ask for no app\'s _About');
      assert.deepEqual(m.consoleErrors.slice(memberErrors), [], 'the member\'s page must put no error in the console');
    });

    await limb('limb 6 — a picture rendered only as a path the picture route returned, and an off-site URL sent no request', async () => {
      const path = await (ownerOnTracker.client as StudioClient).uploadPicture(new Blob([PNG], { type: 'image/png' }));
      await updateAbout(ownerOnTracker, 'galaxy', { picture: path });
      await until('the collaborator\'s app picture', path, () => c.page.getByTestId('studio-app-picture').getAttribute('src').catch(() => null));
      await updateAbout(ownerOnTracker, 'galaxy', { picture: `https://${OFFSITE}/logo.png` });
      await updateAbout(accountPage, 'universe', { picture: `//${SHORT_OFFSITE}/${crypto.randomUUID()}.png` });
      await ownerOnTracker.client.patchMyProfile({ picture: `https://${OFFSITE}/olive.png` });
      await until('the collaborator\'s app picture after the off-site write', 0, () => c.page.getByTestId('studio-app-picture').count());
      await until('the first letter of the app\'s name in its place', 'D', () => c.page.getByTestId('scope-initial').textContent());
      await o.page.reload({ waitUntil: 'domcontentloaded' });
      await until('the owner\'s account header', 'Acme', () => textOf(o.page, 'universe-name'));
      await new Promise((r) => setTimeout(r, 3_000));
      assert.deepEqual(offsite, [], 'no page may ask the off-site host for a picture');
    });
    await limb('limb 7 — the collaborator\'s Studio showed the slug after the owner revoked anyone at about and renamed the app, and kept working', async () => {
      const before = c.consoleErrors.length;
      await ownerOnTracker.client.orgTree.revokePermission(ABOUT_NODE_ID, ANYONE);
      try {
        // The revoke reaches a resource subscriber at the resource's next update, which this is.
        await updateAbout(ownerOnTracker, 'galaxy', { name: 'Renamed Desk' });
        const seen = new Set<string | undefined>();
        await until('the collaborator\'s upper left after the revoke and the rename', 'tracker', async () => {
          const shown = await textOf(c.page, 'studio-app-name');
          seen.add(shown);
          return shown;
        });
        assert.ok(!seen.has('Renamed Desk'), 'the page must never show the name written after the revoke');
        await until('the account beneath', 'Acme', () => textOf(c.page, 'studio-account-name'));
        assert.ok(await c.page.getByPlaceholder(COMPOSER).isVisible(), 'the composer must still show');
        await new Promise((r) => setTimeout(r, 2_000));
        assert.deepEqual(c.consoleErrors.slice(before), [], 'the revoke must put no error in the console');
      } finally {
        await ownerOnTracker.client.orgTree.setPermission(ABOUT_NODE_ID, ANYONE, 'read');
      }
    });

  } finally {
    for (const d of drivers) d.dispose();
    await browser.close();
    await vite.close();
  }
  if (failures.length) throw new Error(`${failures.length} limb(s) failed:\n  ${failures.join('\n  ')}`);
}
