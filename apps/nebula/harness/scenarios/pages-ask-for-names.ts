/**
 * **Each page asks for its own scope's name: the account's page for the account's, Studio for the
 * app's, in the form the URL opens as `?about` — on a real stack, in real browsers, by real people.**
 *
 * The owner signs the account and its first app up in a browser and presses Later on the form
 * Studio opens for the app's name. Everyone else joins by a real email followed as sent: a
 * collaborator by the node invite to the app's conversation, a member of the account who holds no
 * dominion by a scope invite to the account, and a Galaxy admin of the app by a scope invite. Every
 * page records each URL it shows, its own `replaceState` and `pushState` included.
 *
 *  1. **An admin who opens an account or app with no name is shown the form, and a viewer who may
 *     not write is not.** The owner's account page opens it at `?about`. The collaborator's Studio
 *     and the member's account page show the slug, open no form, and never show `?about`.
 *     Mutation: let every viewer fill the form, and the collaborator's page opens it.
 *  2. **Later closes the form and writes nothing, and the next load asks again.** Later takes
 *     `?about` out of the URL, and the account's `_About` keeps its version. Mutation: remember
 *     Later in the browser, and the reload does not ask.
 *  3. **Save records the name, picture and description under the admin who typed them, and Studio
 *     shows them without a reload.** The Galaxy admin's Studio opened the form for the app's name on
 *     arrival, and the picture is a real upload. Save takes `?about` out of the URL. Mutation: write
 *     the picked file's name in place of the route's path, and the picture does not load.
 *  4. **An app's admin is never asked for the account's name in Studio.** The Galaxy admin's Save
 *     named the app, and the account's `_About` still has no name. Mutation: fill Studio's form from
 *     the account's entry, and its Save is refused.
 *  5. **The avatar menu's entry opens the same form at `?about`, filled with what the Resource
 *     holds, and a link with `?about` opens it for an admin and nothing for a viewer who may not
 *     write.** The collaborator's menu has no entry. Mutation: open the form from component state,
 *     and the owner's pasted link shows no form.
 *  6. **A named account never opens the form while it loads, and neither does a named app.** Once
 *     the owner names the account through its form, a fresh page on it shows no URL with `?about`.
 *  7. **A Save from a form someone else saved past is refused, keeps the form open, and the next
 *     Save replaces theirs.** The owner opens the app's form and types; the Galaxy admin saves
 *     another name meanwhile, which the owner's Studio shows. The owner's Save writes nothing and
 *     says why, and the second Save lands the owner's name. Mutations: save without the version the
 *     form was filled from, and the first Save writes over the admin's; read no conflict from the
 *     refusal, and the form does not say why.
 *
 *  8. **An admin whose tree reaches the page after its `_About` is still shown the form.** The
 *     owner's fresh page on the account, still unnamed, has its tree's frames held until the
 *     account's `_About` has arrived (`holdFrames`). It runs after limb 2, while the account has no
 *     name. Mutation: work out the permission once, when the entry first arrives, and the form never
 *     opens.
 *  9. **A named account never asks while its `_About` loads.** A fresh page on the named account has
 *     its `_About` frames held until its tree has arrived, so for a few seconds the owner may write
 *     and the entry is not in. The page shows no URL with `?about`. Mutation: ask while the entry
 *     loads, and the page goes to `?about`.
 * 10. **A list of apps that has not loaded shows a skeleton.** A fresh page on the account has the
 *     answer to its list held back. It shows the skeleton, never "No apps yet", and opens no create
 *     form. Mutation: start the list as an empty array, and the page says the account has no apps.
 * 11. **A closed form is not in the page.** A settled account page and a settled Studio each hold no
 *     `dialog` element. Mutation: bind a dialog's `open` attribute on a mounted element again, and
 *     that page holds one.
 * 12. **Of two of the owner's tabs, the second's Save after the first's is refused, says so and keeps
 *     what was typed, and its next Save lands.** Both tabs open the app's form, the first saves a
 *     name, and the second, which shows that name, then saves its own. The first tab and the store
 *     read the second's name back. Mutation: keep naming the version the form was filled from after
 *     a refusal, and the second Save is refused again. It runs last, after limb 11 reads the name
 *     limb 7 saved, and starts from whatever name is stored.
 *
 * Unsteered, every load here read the permission `admin` only once the `_About` had arrived, so
 * limbs 8 and 9 steer the order with the frames the server sent. `about-form.test.ts` holds the same
 * orders as a table, and a form opened before its entry arrived.
 *
 * Each limb keeps its failure under its name, so a red one hides none after it.
 *
 * `needsContainer = false`: auth, platform types and Studio's shell, never a build.
 */
import assert from 'node:assert/strict';
import type { BrowserContext, Page } from 'playwright';
import { waitForEmail, uniqueTestEmail } from '@lumenize/email-test/client';
import { ABOUT_ID } from '@lumenize/resources/client';
import type { NodeInviteAck } from '@lumenize/resources';
import { CHAT_MESSAGE_ONTOLOGY_VERSION, COLLABORATOR_GRANTS, StudioClient } from '@lumenize/nebula/client';
import type { Galaxy } from '@lumenize/nebula';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar } from '../lib/harness';
import { testSlug } from '../lib/test-scopes';
import {
  launchChromium, bootStudioVite, instrumentedPage, signUpInBrowser, answerAboutForm, holdFrames, type FrameHold, type InstrumentedPage,
} from '../lib/browser';
import { refreshAccessToken } from '../../test/lib/email-login';

export const needsContainer = false;

const UNIVERSE = testSlug('asked');
const APP = `${UNIVERSE}.notes`;
const COMPOSER = 'Describe a change…';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');

/**
 * Records every URL a page shows in `window.__urls`: the one it loaded at, then each `pushState`
 * and `replaceState`. A string, since `tsx` wraps a named function with a helper the page lacks.
 */
const RECORD_URLS = `(() => {
  const urls = [location.href];
  window.__urls = urls;
  for (const k of ['pushState', 'replaceState']) {
    const orig = history[k].bind(history);
    history[k] = (s, t, u) => { orig(s, t, u); urls.push(location.href); };
  }
})()`;

type Session = { accessToken: string; sub: string };

/** The `href` of the magic link an email carries. */
function linkIn(mail: { html?: string }): string {
  const href = /href="([^"]*\/auth\/magic-link\?token=[^"]*)"/.exec(mail.html ?? '')?.[1];
  assert.ok(href, 'the email carried no magic link');
  return href.replace(/&amp;/g, '&');
}

/** The trimmed text of a test id, or `undefined` while the page has none. */
async function textOf(page: Page, testId: string): Promise<string | undefined> {
  const el = page.getByTestId(testId).first();
  return (await el.count()) ? (await el.textContent())?.replace(/\s+/g, ' ').trim() : undefined;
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

/** Every URL this page's document has shown that carries `about` in its query. */
async function aboutUrls(page: Page): Promise<string[]> {
  const urls = await page.evaluate(() => (window as unknown as { __urls?: string[] }).__urls ?? []);
  return urls.filter((u) => new URL(u).searchParams.has('about'));
}

/** Whether the form is showing on `page` now. */
const formShows = (page: Page) => page.getByTestId('about-name').isVisible();

/** Wait for `hold` to let its frames go, and check a frame it waited for did, after it held some. */
async function released(hold: FrameHold): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (hold.releasedBy === undefined && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
  assert.equal(hold.releasedBy, 'until', `the frames must be held until the one waited for arrived: ${hold.seen.join(' | ')}`);
  assert.ok(hold.held > 0, `the hold must hold at least one frame: ${hold.seen.join(' | ')}`);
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
  const person = async (): Promise<InstrumentedPage> => {
    const inst = await instrumentedPage(browser);
    await inst.page.context().addInitScript(RECORD_URLS);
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
  /** A fresh page in `context` at `url`. */
  const open = async (context: BrowserContext, url: string): Promise<Page> => {
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    return page;
  };
  /** The `_About` at `driver`'s own mesh node, read once. */
  const aboutOf = async (driver: Driver) => await driver.client.resources.read('_About', ABOUT_ID);
  const studioUrl = `${vite.scopeUrl(APP)}/`;
  const accountUrl = `${vite.scopeUrl(UNIVERSE)}/`;

  try {
    // ── The owner: the account and `notes`, claimed through the rendered sign-up ────────────────
    const ownerEmail = uniqueTestEmail();
    const o = await person();
    await signUpInBrowser(o, vite.viteBaseUrl, { universe: UNIVERSE, appSlug: 'notes', email: ownerEmail, nickname: 'Olive', testToken, later: true });
    const cookie = (await o.page.context().cookies()).find((c) => c.name === `__Host-refresh-token.${UNIVERSE}`);
    assert.ok(cookie, "the owner's sign-up set no refresh cookie for the account");
    const ownerOn = (scope: string) => refreshAccessToken(stack.baseUrl, { refreshToken: cookie.value, authScope: UNIVERSE }, scope);
    const accountPage = await connect(UNIVERSE, await ownerOn(UNIVERSE));
    const ownerOnApp = await connect(APP, await ownerOn(APP), StudioClient);

    // ── The collaborator, the account's member and the Galaxy admin, each by a real invite ──────
    const collaboratorEmail = uniqueTestEmail();
    const memberEmail = uniqueTestEmail();
    const adminEmail = uniqueTestEmail();
    const c = await person();
    const m = await person();
    const g = await person();
    {
      const collaboratorWaiter = waitForEmail({ testToken, instance: APP, to: collaboratorEmail, timeout: 60_000 });
      const memberWaiter = waitForEmail({ testToken, instance: UNIVERSE, to: memberEmail, timeout: 60_000 });
      const adminWaiter = waitForEmail({ testToken, instance: APP, to: adminEmail, timeout: 60_000 });
      try {
        const ack = await ownerOnApp.client.lmz.callAsync('GALAXY', APP,
          ownerOnApp.client.ctn<Galaxy>().resources.invite(CHAT_MESSAGE_ONTOLOGY_VERSION, [{ email: collaboratorEmail, grants: COLLABORATOR_GRANTS }])) as NodeInviteAck;
        assert.deepEqual(ack, { accepted: 1, errors: [] }, `the collaborator's invite ack: ${JSON.stringify(ack)}`);
        const asMember = await accountPage.client.invite(UNIVERSE, [{ email: memberEmail }]);
        assert.deepEqual(asMember.errors, [], `the member's invite failed: ${JSON.stringify(asMember.errors)}`);
        const asAdmin = await accountPage.client.invite(APP, [{ email: adminEmail, scopeAdmin: true }]);
        assert.deepEqual(asAdmin.errors, [], `the Galaxy admin's invite failed: ${JSON.stringify(asAdmin.errors)}`);
        await acceptIn(c, collaboratorWaiter.emailPromise, APP, 'Cora');
        await acceptIn(m, memberWaiter.emailPromise, UNIVERSE, 'Milo');
        await acceptIn(g, adminWaiter.emailPromise, APP, 'Gale');
      } finally {
        collaboratorWaiter.cleanup();
        memberWaiter.cleanup();
        adminWaiter.cleanup();
      }
    }

    await limb('limb 1 — the owner\'s account page opened the form at ?about, and the collaborator\'s Studio and the member\'s account page showed the slug and no form', async () => {
      await o.page.goto(accountUrl, { waitUntil: 'domcontentloaded' });
      await o.page.getByTestId('about-name').waitFor({ state: 'visible', timeout: 30_000 });
      assert.ok(new URL(o.page.url()).searchParams.has('about'), `the owner's account page must be at ?about, is ${o.page.url()}`);
      assert.equal(await o.page.getByRole('heading', { name: 'About this account' }).count(), 1, 'the form must be the account\'s');

      await c.page.getByPlaceholder(COMPOSER).waitFor({ state: 'visible', timeout: 60_000 });
      await until('the collaborator\'s upper left', 'notes', () => textOf(c.page, 'studio-app-name'));
      await until('the member\'s account header', UNIVERSE, () => textOf(m.page, 'universe-name'));
      // The Galaxy admin's Studio, opened alongside, shows the form once its entry and tree arrive;
      // the readers' pages have had as long by then.
      await g.page.getByTestId('about-name').waitFor({ state: 'visible', timeout: 30_000 });
      await new Promise((r) => setTimeout(r, 2_000));
      assert.equal(await formShows(c.page), false, 'the collaborator must see no form');
      assert.equal(await formShows(m.page), false, 'the member must see no form');
      assert.deepEqual([...await aboutUrls(c.page), ...await aboutUrls(m.page)], [], 'no reader\'s page may show ?about');
    });

    await limb('limb 2 — Later closed the owner\'s form, took ?about out of the URL and wrote nothing, and the reload asked again', async () => {
      const before = (await aboutOf(accountPage))?.meta.validFrom;
      await o.page.getByTestId('about-later').click();
      await o.page.getByTestId('about-name').waitFor({ state: 'hidden', timeout: 10_000 });
      assert.equal(new URL(o.page.url()).searchParams.has('about'), false, `Later must take ?about out of the URL, is ${o.page.url()}`);
      assert.equal((await aboutOf(accountPage))?.meta.validFrom, before, 'Later must write nothing');
      await o.page.reload({ waitUntil: 'domcontentloaded' });
      await o.page.getByTestId('about-name').waitFor({ state: 'visible', timeout: 30_000 });
      await answerAboutForm(o.page, 'later');
    });

    // Limb 8 runs here, while the account still has no name.
    await limb('limb 8 — with its tree held until the account\'s _About had arrived, the owner\'s fresh page still opened the form', async () => {
      const fresh = await o.page.context().newPage();
      try {
        // The account's page also reads each app's `_About`, whose frames name the app.
        const hold = await holdFrames(fresh, { hold: (f) => f.includes('_OrgNode'), until: (f) => f.includes('_About') && !f.includes(APP), settleMs: 2_000 });
        await fresh.goto(accountUrl, { waitUntil: 'domcontentloaded' });
        await released(hold);
        await fresh.getByTestId('about-name').waitFor({ state: 'visible', timeout: 30_000 });
        assert.ok(new URL(fresh.url()).searchParams.has('about'), `the page must be at ?about, is ${fresh.url()}`);
        await answerAboutForm(fresh, 'later');
      } finally {
        await fresh.close();
      }
    });

    let adminSub = '';
    await limb('limb 3 — the Galaxy admin\'s Save recorded the app\'s name, picture and description under them, and Studio showed them without a reload', async () => {
      const adminCookie = (await g.page.context().cookies()).find((k) => k.name === `__Host-refresh-token.${APP}`);
      assert.ok(adminCookie, 'the Galaxy admin\'s accept set no refresh cookie for the app');
      adminSub = (await refreshAccessToken(stack.baseUrl, { refreshToken: adminCookie.value, authScope: APP }, APP)).sub;
      assert.equal(await g.page.getByRole('heading', { name: 'About this app' }).count(), 1, 'the Galaxy admin\'s form must be the app\'s');
      await g.page.evaluate(() => { (window as unknown as { __kept?: number }).__kept = 1; });
      await g.page.getByTestId('about-name').fill('Field Notes');
      await g.page.getByTestId('about-description').fill('Notes from the field');
      await g.page.getByTestId('about-picture-input').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG });
      await g.page.getByTestId('about-picture-img').waitFor({ state: 'visible', timeout: 20_000 });
      await g.page.getByTestId('about-save').click();
      await g.page.getByTestId('about-name').waitFor({ state: 'hidden', timeout: 20_000 });
      assert.equal(new URL(g.page.url()).searchParams.has('about'), false, `Save must take ?about out of the URL, is ${g.page.url()}`);
      await until('the Galaxy admin\'s upper left', 'Field Notes', () => textOf(g.page, 'studio-app-name'));
      await until('the app\'s picture, loaded', true, () => g.page.getByTestId('studio-app-picture')
        .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0));
      assert.equal(await g.page.evaluate(() => (window as unknown as { __kept?: number }).__kept), 1, 'Studio must show them without a reload');
      const about = await aboutOf(ownerOnApp);
      const value = about?.value as { name?: string; picture?: string; description?: string } | undefined;
      assert.equal(value?.name, 'Field Notes');
      assert.equal(value?.description, 'Notes from the field');
      assert.match(value?.picture ?? '', /^\/pictures\/[0-9a-f-]{36}\.png$/, `the picture must be the route's path, is ${value?.picture}`);
      assert.equal(about?.meta.recordedClaims?.sub, adminSub, 'the record must name the Galaxy admin who saved');
    });

    await limb('limb 4 — the Galaxy admin\'s Studio named the app and never asked for the account\'s name', async () => {
      assert.equal(((await aboutOf(accountPage))?.value as { name?: string } | undefined)?.name, undefined, 'the account must still have no name');
      assert.equal(await textOf(g.page, 'studio-account-name'), UNIVERSE, 'Studio must still show the account\'s slug');
      assert.equal(await formShows(g.page), false, 'Studio must not ask again');
    });

    await limb('limb 5 — the avatar menu opened the form at ?about filled from the Resource, a pasted link opened it for the owner, and the collaborator got neither', async () => {
      await o.page.goto(studioUrl, { waitUntil: 'domcontentloaded' });
      await o.page.getByPlaceholder(COMPOSER).waitFor({ state: 'visible', timeout: 60_000 });
      await until('the owner\'s upper left', 'Field Notes', () => textOf(o.page, 'studio-app-name'));
      assert.equal(await formShows(o.page), false, 'a named app must not ask');
      await o.page.getByTitle('Account', { exact: true }).click();
      await o.page.getByTestId('menu-about').click();
      await o.page.getByTestId('about-name').waitFor({ state: 'visible', timeout: 10_000 });
      assert.ok(new URL(o.page.url()).searchParams.has('about'), `the menu must navigate to ?about, is ${o.page.url()}`);
      assert.equal(await o.page.getByTestId('about-name').inputValue(), 'Field Notes');
      assert.equal(await o.page.getByTestId('about-description').inputValue(), 'Notes from the field');
      assert.equal(await o.page.getByTestId('about-picture-img').count(), 1, 'the form must show the app\'s picture');
      await answerAboutForm(o.page, 'later');

      const pasted = await open(o.page.context(), `${studioUrl}?about`);
      await pasted.getByTestId('about-name').waitFor({ state: 'visible', timeout: 30_000 });
      assert.equal(await pasted.getByTestId('about-name').inputValue(), 'Field Notes');
      await pasted.close();

      const readerPasted = await open(c.page.context(), `${studioUrl}?about`);
      await readerPasted.getByPlaceholder(COMPOSER).waitFor({ state: 'visible', timeout: 60_000 });
      await until('the collaborator\'s upper left', 'Field Notes', () => textOf(readerPasted, 'studio-app-name'));
      await new Promise((r) => setTimeout(r, 2_000));
      assert.equal(await formShows(readerPasted), false, 'a pasted ?about must open nothing for the collaborator');
      await readerPasted.getByTitle('Account', { exact: true }).click();
      await readerPasted.getByTestId('menu-profile').waitFor({ state: 'visible', timeout: 10_000 });
      assert.equal(await readerPasted.getByTestId('menu-about').count(), 0, 'the collaborator\'s menu must have no About entry');
      await readerPasted.close();
    });

    await limb('limb 6 — once the owner named the account through its form, a fresh page on it and on the named app showed no URL with ?about', async () => {
      await o.page.goto(accountUrl, { waitUntil: 'domcontentloaded' });
      await answerAboutForm(o.page, 'Acme Labs');
      await until('the owner\'s account header', 'Acme Labs', () => textOf(o.page, 'universe-name'));
      const about = await aboutOf(accountPage);
      assert.equal((about?.value as { name?: string } | undefined)?.name, 'Acme Labs');
      assert.equal(about?.meta.recordedClaims?.sub, accountPage.sub, 'the record must name the owner who saved');

      for (const url of [accountUrl, studioUrl]) {
        const fresh = await open(o.page.context(), url);
        const shown = url === accountUrl ? 'universe-name' : 'studio-account-name';
        await until(`a fresh page's account name at ${url}`, 'Acme Labs', () => textOf(fresh, shown), 30_000);
        await new Promise((r) => setTimeout(r, 2_000));
        assert.deepEqual(await aboutUrls(fresh), [], `a fresh page at ${url} must show no URL with ?about`);
        assert.equal(await formShows(fresh), false, `a fresh page at ${url} must open no form`);
        await fresh.close();
      }
    });

    await limb('limb 7 — the owner\'s Save, filled before the Galaxy admin saved, was refused and said why, and the next Save landed the owner\'s name', async () => {
      await o.page.goto(`${studioUrl}?about`, { waitUntil: 'domcontentloaded' });
      await o.page.getByTestId('about-name').waitFor({ state: 'visible', timeout: 30_000 });
      await until('the owner\'s form, filled', 'Field Notes', () => o.page.getByTestId('about-name').inputValue());
      await o.page.getByTestId('about-name').fill('Owner Notes');

      await g.page.goto(`${studioUrl}?about`, { waitUntil: 'domcontentloaded' });
      await g.page.getByTestId('about-name').waitFor({ state: 'visible', timeout: 30_000 });
      await answerAboutForm(g.page, 'Gale Notes');
      await until('the owner\'s upper left, after the admin saved', 'Gale Notes', () => textOf(o.page, 'studio-app-name'));

      await o.page.getByTestId('about-save').click();
      await until('the owner\'s form error', 'Someone else saved a change while this was open. Save again to replace it with yours, or press Later to keep theirs.',
        () => textOf(o.page, 'about-error'));
      assert.equal(await formShows(o.page), true, 'a refused Save must keep the form open');
      assert.equal(await o.page.getByTestId('about-name').inputValue(), 'Owner Notes', 'a refused Save must keep what the owner typed');
      assert.equal(((await aboutOf(ownerOnApp))?.value as { name?: string } | undefined)?.name, 'Gale Notes', 'a refused Save must write nothing');

      await o.page.getByTestId('about-save').click();
      await o.page.getByTestId('about-name').waitFor({ state: 'hidden', timeout: 20_000 });
      await until('the owner\'s upper left, after the second Save', 'Owner Notes', () => textOf(o.page, 'studio-app-name'));
      const about = await aboutOf(ownerOnApp);
      assert.equal((about?.value as { name?: string } | undefined)?.name, 'Owner Notes');
      assert.equal(about?.meta.recordedClaims?.sub, ownerOnApp.sub, 'the record must name the owner who saved');
    });

    await limb('limb 9 — with its _About held until its tree had arrived, a fresh page on the named account showed no URL with ?about', async () => {
      const fresh = await o.page.context().newPage();
      try {
        const hold = await holdFrames(fresh, { hold: (f) => f.includes('_About'), until: (f) => f.includes('_OrgNode'), settleMs: 3_000 });
        await fresh.goto(accountUrl, { waitUntil: 'domcontentloaded' });
        await released(hold);
        await until('the fresh page\'s account name', 'Acme Labs', () => textOf(fresh, 'universe-name'), 30_000);
        await new Promise((r) => setTimeout(r, 2_000));
        assert.deepEqual(await aboutUrls(fresh), [], 'a page whose entry is still loading must show no URL with ?about');
        assert.equal(await formShows(fresh), false, 'a named account must open no form');
      } finally {
        await fresh.close();
      }
    });

    await limb('limb 10 — while its list of apps was held back, the account\'s page showed a skeleton, never "No apps yet", and opened no create form', async () => {
      const fresh = await o.page.context().newPage();
      try {
        // The list is the answer to `scopes.expand`, the one frame that carries a `children` array.
        const hold = await holdFrames(fresh, { hold: (f) => f.includes('"children"'), until: (f) => f.includes('_About') && !f.includes(APP), settleMs: 3_000 });
        await fresh.goto(accountUrl, { waitUntil: 'domcontentloaded' });
        await until('the fresh page\'s account name', 'Acme Labs', () => textOf(fresh, 'universe-name'), 30_000);
        assert.equal(hold.releasedBy === undefined || hold.held > 0, true, `the list must still be held: ${hold.seen.join(' | ')}`);
        assert.equal(await fresh.getByTestId('universe-apps-loading').isVisible(), true, 'a list that has not loaded must show its skeleton');
        assert.equal(await fresh.getByText('No apps yet').count(), 0, 'a list that has not loaded must not say the account has no apps');
        assert.equal(new URL(fresh.url()).searchParams.has('create'), false, `a list that has not loaded must open no create form, is ${fresh.url()}`);
        await released(hold);
        await fresh.locator(`[data-scope="${APP}"]`).waitFor({ state: 'visible', timeout: 30_000 });
        assert.equal(await fresh.getByTestId('universe-apps-loading').count(), 0, 'the skeleton must go once the list has loaded');
      } finally {
        await fresh.close();
      }
    });

    await limb('limb 11 — a closed form is not in the page: a settled account page and a settled Studio each hold no dialog', async () => {
      const fresh = await o.page.context().newPage();
      try {
        await fresh.goto(accountUrl, { waitUntil: 'domcontentloaded' });
        await fresh.locator(`[data-scope="${APP}"]`).waitFor({ state: 'visible', timeout: 30_000 });
        assert.equal(await fresh.locator('dialog').count(), 0, 'the account\'s page must mount no dialog while none is open');
      } finally {
        await fresh.close();
      }
      await until('the owner\'s Studio heading', 'Owner Notes', () => textOf(o.page, 'studio-app-name'));
      assert.equal(await o.page.locator('dialog').count(), 0, 'Studio must mount no dialog while none is open');
    });

    await limb('limb 12 — of two of the owner\'s tabs, the second\'s Save after the first\'s was refused and said why, and its next Save landed', async () => {
      // Whatever name the limbs before left, so this limb fails only for its own reason.
      const stored = ((await aboutOf(ownerOnApp))?.value as { name?: string } | undefined)?.name ?? '';
      const second = await o.page.context().newPage();
      try {
        for (const tab of [o.page, second]) {
          await tab.goto(`${studioUrl}?about`, { waitUntil: 'domcontentloaded' });
          await tab.getByTestId('about-name').waitFor({ state: 'visible', timeout: 30_000 });
          await until('each tab\'s form, filled', stored, () => tab.getByTestId('about-name').inputValue());
        }
        await second.getByTestId('about-name').fill('Second Tab Notes');
        await answerAboutForm(o.page, 'First Tab Notes');
        await until('the second tab\'s upper left, after the first tab saved', 'First Tab Notes', () => textOf(second, 'studio-app-name'));

        await second.getByTestId('about-save').click();
        await until('the second tab\'s form error', 'Someone else saved a change while this was open. Save again to replace it with yours, or press Later to keep theirs.',
          () => textOf(second, 'about-error'));
        assert.equal(await second.getByTestId('about-name').inputValue(), 'Second Tab Notes', 'a refused Save must keep what was typed');

        await second.getByTestId('about-save').click();
        await until('the first tab\'s upper left, after the second tab saved again', 'Second Tab Notes', () => textOf(o.page, 'studio-app-name'));
        assert.equal(((await aboutOf(ownerOnApp))?.value as { name?: string } | undefined)?.name, 'Second Tab Notes', 'the store must hold the second tab\'s name');
      } finally {
        await second.close();
      }
    });
  } finally {
    for (const d of drivers) d.dispose();
    await browser.close();
    await vite.close();
  }
  if (failures.length) throw new Error(`${failures.length} limb(s) failed:\n  ${failures.join('\n  ')}`);
}
