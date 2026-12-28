/**
 * **A new app has a page to wait on, `/setup/crm` on its account's host, and it opens Studio by
 * itself without taking anyone away from what they are typing — on a real stack, in real browsers.**
 *
 * Until its certificate is served, a new app's host refuses every connection. Deployed, limb 1 meets
 * that wait for real, and prints how long it was. A local host answers at once, so there each limb
 * makes the wait by failing the page's requests to the app's host (`steerHost`), and asserts how many
 * it failed and that the page moved only after enough answers in a row. The limbs that need a wait
 * more than once run locally alone.
 *
 * The owner signs up in a browser and names the account. Olive then makes two more apps with
 * "Create app", `crm` and `books`.
 *
 *  1. **"Create app" leads to the app's setup page, and what is saved there is stored under the
 *     person who saved it.** The page offers no name, since the form gave one. The logo and
 *     description are stored beside that name. Loaded again, the page offers only what is still
 *     empty, and with all of it saved it offers nothing. *Reds if the first Save writes the
 *     description as the whole `_About`, which erases the name.*
 *  2. **With nothing unsaved, Studio opens by itself, and Back returns to the account's page.** *Reds
 *     if the page leaves at the host's first answer, or adds a history entry of its own.*
 *  3. **Two answers and then a failure are not enough.** *Reds if one failure does not start the
 *     count again.*
 *  4. **A description typed and not saved keeps the page for ten seconds, and "Open Studio without
 *     saving" stores nothing.** This is the second app, whose page offers neither the account's logo
 *     nor the person's picture, since limb 1 saved both. *Reds if the page leaves whatever is typed.*
 *  5. **"Save and open Studio" stores the text first.** *Reds if it moves without saving.*
 *  6. **A picture still uploading keeps the page, though every field is blank.** Its upload is held.
 *     *Reds if "unsaved" is read from the text alone.*
 *  7. **A refused Save keeps what was typed and says so beside its part, and the next Save keeps the
 *     other change.** Olive renames the app elsewhere between the read and the write of the page's
 *     Save. *Reds if the write names no version, which lands over the rename.*
 *  8. **`/setup/nothere` says that there is no such app, links to the account's page and calls no mesh
 *     node of that name.** `/setup/no%20slug`, whose path holds no slug, says the same. *Reds if the
 *     page takes any slug for an app.*
 *  9. **From Home, Olive's row for the app leads to its setup page, and Gale, invited to the app
 *     alone, waits on the platform host.** *Reds if Home sends everyone to the setup page, where Gale
 *     has no session.*
 *
 * What both waits say after ten minutes is `test/chromium/host-wait.test.ts`'s, with the clock moved.
 *
 * `needsContainer = false`: auth, `_About`s and Studio's shell, never a build.
 */
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import { ABOUT_ID } from '@lumenize/resources/client';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar, NEW_HOST_TIMEOUT_MS } from '../lib/harness';
import { limbs } from '../lib/limbs';
import { testSlug } from '../lib/test-scopes';
import { until } from '../lib/until';
import {
  launchChromium, bootStudioVite, instrumentedPage, signUpInBrowser, sessionInBrowser, letterLink, acceptInviteInBrowser, holdFrames, homeRow, drawPngs, captureArtifacts,
  steerHost, movedOnceReady, type HostSteering,
} from '../lib/browser';

export const needsContainer = false;

const ACCOUNT = testSlug('wait');
const CRM = `${ACCOUNT}.crm`;
const BOOKS = `${ACCOUNT}.books`;
const LOCAL = process.env.HARNESS_TARGET_URL === undefined;
const COMPOSER = 'Describe a change…';
/** How long a page with something unsaved is watched for a move it must not make. */
const STAYS_MS = 10_000;

type About = { name?: string; picture?: string; description?: string };
const PICTURE = /^\/pictures\/[0-9a-f-]{36}\.png$/;

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const { limb, finish } = limbs();
  /** A limb that fails or holds a page's requests, so it runs on a local stack alone. */
  const localLimb = async (name: string, checks: () => Promise<void>) => {
    if (LOCAL) await limb(name, checks);
    else console.log(`  – skipped here, since it makes its own wait: ${name}`);
  };

  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  let owner: Driver | undefined;
  const accountUrl = vite.scopeUrl(ACCOUNT);
  const setupUrl = (app: string) => `${accountUrl}/setup/${app}`;
  try {
    const inst = await instrumentedPage(browser);
    const { page } = inst;
    await signUpInBrowser(inst, vite.viteBaseUrl, {
      universe: ACCOUNT, appSlug: 'first', accountName: 'Acme Labs', email: uniqueTestEmail(), nickname: 'Olive', testToken,
    });
    const [logo] = (await drawPngs(page, 1)).map((b64) => ({ name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') }));
    owner = await connectDriver({ baseUrl: vite.viteBaseUrl, origin: stack.origin }, {
      scope: ACCOUNT, session: await sessionInBrowser(page, stack.baseUrl, ACCOUNT, ACCOUNT),
    });
    const { client, sub } = owner;

    /** The `_About` of the app `scope`, or of the account, read once from its own mesh node. */
    const homeOf = (scope: string) => (scope === ACCOUNT ? client.resources : client.at({ bindingName: 'GALAXY', instanceName: scope }).resources);
    const aboutOf = async (scope: string) => {
      const stored = await homeOf(scope).read('_About', ABOUT_ID);
      assert.ok(stored, `${scope} must hold an _About`);
      return { value: stored.value as About, by: stored.meta.recordedClaims?.sub, validFrom: stored.meta.validFrom };
    };
    /** Write `value` as the whole `_About` of `scope`, over the version `validFrom`. */
    const writeAbout = (scope: string, value: About, validFrom: string) =>
      homeOf(scope).transaction({ [ABOUT_ID]: { op: 'update', typeName: '_About', ifUnchangedSince: validFrom, value } });
    const createApp = async (name: string, slug: string) => {
      await page.goto(`${accountUrl}/`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'Create app' }).click();
      await page.getByTestId('create-name').fill(name);
      await page.getByTestId('create-slug').fill(slug);
      await page.getByRole('button', { name: 'Create', exact: true }).click();
    };
    const openSetup = async (on: Page, app: string) => {
      await on.goto(setupUrl(app), { waitUntil: 'domcontentloaded' });
      await on.getByTestId('host-wait-seconds').waitFor({ state: 'visible', timeout: 30_000 });
    };
    const save = async (on: Page, part: 'app' | 'account' | 'person') => {
      await on.getByTestId(`setup-${part}-save`).click();
      await on.getByTestId(`setup-${part}`).getByTestId('setup-saved').waitFor({ state: 'visible', timeout: 20_000 });
    };
    /** Which parts the page offers now. */
    const partsShown = async (on: Page) => {
      const parts: string[] = [];
      for (const part of ['app', 'account', 'person']) if (await on.getByTestId(`setup-${part}`).count()) parts.push(part);
      return parts;
    };
    /** Which parts a page just loaded offers, given time for one it should not offer to appear. */
    const offered = async (on: Page) => { await on.waitForTimeout(2_000); return partsShown(on); };
    const inStudio = async (on: Page, scope: string) => {
      await on.waitForURL((u) => u.origin === vite.scopeUrl(scope), { timeout: NEW_HOST_TIMEOUT_MS });
      await on.getByPlaceholder(COMPOSER).waitFor({ state: 'visible', timeout: 60_000 });
    };
    /** The page has said the app is ready, and stays while it is watched. */
    const stays = async (on: Page, app: string) => {
      await on.getByTestId('setup-ready').waitFor({ state: 'visible', timeout: 20_000 });
      await on.waitForTimeout(STAYS_MS);
      assert.equal(on.url(), setupUrl(app), `the page must stay for ${STAYS_MS} ms with something unsaved`);
      assert.equal(await on.getByTestId('setup-ready').isVisible(), true, 'and still say the app is ready');
    };
    /** Run `body` in a page of Olive's own that waits for `scope`, and close it. */
    const waitingTab = async (scope: string, body: (tab: Page, host: HostSteering) => Promise<void>, fails?: (n: number) => boolean) => {
      const tab = await page.context().newPage();
      try { await body(tab, await steerHost(tab, vite.scopeUrl(scope), fails)); } finally { await tab.close(); }
    };

    let crm: HostSteering | undefined;
    let waitBegan = 0;
    await limb('limb 1 — "Create app" led to the app\'s setup page, which stored the logo and description beside the name under Olive, and offered only what was still empty', async () => {
      if (LOCAL) crm = await steerHost(page, vite.scopeUrl(CRM));
      await createApp('Customer Records', 'crm');
      await page.waitForURL(setupUrl('crm'), { timeout: 60_000 });
      waitBegan = Date.now();
      await page.getByTestId('setup-app-title').filter({ hasText: 'Customer Records' }).waitFor({ state: 'visible', timeout: 30_000 });
      const named = await aboutOf(CRM);
      assert.deepEqual(named, { value: { name: 'Customer Records' }, by: sub, validFrom: named.validFrom });

      await page.getByTestId('setup-app-description').fill('Who we sell to');
      assert.equal(await page.getByTestId('setup-app-name').count(), 0, 'a named app must not be asked its name');
      await page.getByTestId('setup-app-picture-input').setInputFiles(logo!);
      await page.getByTestId('setup-app-picture-img').waitFor({ state: 'visible', timeout: 20_000 });
      await captureArtifacts(inst, 'waiting-page');
      await save(page, 'app');
      const { value, by } = await aboutOf(CRM);
      assert.deepEqual({ ...value, picture: undefined }, { name: 'Customer Records', description: 'Who we sell to', picture: undefined });
      assert.match(value.picture ?? '', PICTURE);
      assert.equal(by, sub, 'the record must name Olive');

      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByTestId('setup-account').waitFor({ state: 'visible', timeout: 30_000 });
      assert.deepEqual(await offered(page), ['account', 'person'], 'loaded again, the page must offer only what is still empty');

      assert.equal(await page.getByTestId('setup-account-name').count(), 0, 'a named account must not be asked its name');
      await page.getByTestId('setup-account-description').fill('Labs of all kinds');
      await page.getByTestId('setup-account-picture-input').setInputFiles(logo!);
      await save(page, 'account');
      const account = await aboutOf(ACCOUNT);
      assert.deepEqual({ ...account.value, picture: undefined }, { name: 'Acme Labs', description: 'Labs of all kinds', picture: undefined });
      assert.match(account.value.picture ?? '', PICTURE);
      await page.getByTestId('setup-person-name').fill('Olive Ortiz');
      await page.getByTestId('setup-person-picture-input').setInputFiles(logo!);
      await save(page, 'person');

      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByTestId('host-wait-seconds').waitFor({ state: 'visible', timeout: 30_000 });
      assert.deepEqual(await offered(page), [], 'with everything saved, the page must offer nothing');
    });

    await limb('limb 2 — with nothing unsaved, Studio opened by itself once its host was ready, and Back returned to the account\'s page', async () => {
      assert.equal(page.url(), setupUrl('crm'), 'the page must still be waiting');
      crm?.answer();
      await inStudio(page, CRM);
      if (crm) movedOnceReady(crm);
      console.log(`    the wait was ${Math.round((Date.now() - waitBegan) / 1000)} s${crm ? `, with ${crm.log.filter((r) => r === 'failed').length} requests failed` : ''}`);
      await page.goBack({ waitUntil: 'domcontentloaded' });
      await page.getByTestId('universe-name').waitFor({ state: 'visible', timeout: 30_000 });
      assert.equal(new URL(page.url()).origin + new URL(page.url()).pathname, `${accountUrl}/`, 'Back must return to the account\'s page');
    });

    await localLimb('limb 3 — a host that answered twice and then failed was not entered until it had answered enough times in a row', async () => {
      await waitingTab(CRM, async (tab, host) => {
        await tab.goto(setupUrl('crm'), { waitUntil: 'domcontentloaded' });
        await inStudio(tab, CRM);
        assert.deepEqual(host.log.slice(0, 3), ['answered', 'answered', 'failed'], 'the host must have answered twice and then failed');
        movedOnceReady(host);
      }, (n) => n === 3);
    });

    await localLimb('limb 4 — the second app\'s page offered neither the account\'s logo nor the person\'s picture, stayed with a description unsaved, and "Open Studio without saving" stored nothing', async () => {
      // This page's requests to `books` are left alone, so its host answers at once.
      await createApp('Books', 'books');
      await inStudio(page, BOOKS);
      await waitingTab(BOOKS, async (tab, host) => {
        await openSetup(tab, 'books');
        await tab.getByTestId('setup-app-description').fill('What we have read');
        host.answer();
        await stays(tab, 'books');
        assert.deepEqual(await partsShown(tab), ['app']);
        assert.ok(host.log.includes('failed') && !host.log.includes('opened'), `the page must have met failures and not moved: ${host.log.join(', ')}`);
        assert.equal(await tab.getByTestId('setup-save-and-open').isVisible(), true, 'the page must offer to save first');
        await captureArtifacts({ ...inst, page: tab }, 'waiting-page-ready');
        await tab.getByRole('button', { name: 'Open Studio without saving' }).click();
        await inStudio(tab, BOOKS);
        assert.deepEqual((await aboutOf(BOOKS)).value, { name: 'Books' }, 'nothing typed may be stored');
      });
    });

    await localLimb('limb 5 — "Save and open Studio" stored the description and opened Studio', async () => {
      await waitingTab(BOOKS, async (tab, host) => {
        await openSetup(tab, 'books');
        await tab.getByTestId('setup-app-description').fill('What we have read');
        host.answer();
        await tab.getByTestId('setup-save-and-open').click({ timeout: 20_000 });
        await inStudio(tab, BOOKS);
        movedOnceReady(host);
        assert.deepEqual((await aboutOf(BOOKS)).value, { name: 'Books', description: 'What we have read' });
      });
    });

    await localLimb('limb 6 — a picture still uploading kept the page, with every field blank', async () => {
      let letGo!: () => void;
      const held = new Promise<void>((resolve) => { letGo = resolve; });
      let uploads = 0;
      try {
        await waitingTab(BOOKS, async (tab, host) => {
          await tab.route((url) => url.pathname === '/pictures', async (route) => { uploads++; await held; await route.continue(); });
          await openSetup(tab, 'books');
          await tab.getByTestId('setup-app-picture-input').setInputFiles(logo!);
          host.answer();
          await stays(tab, 'books');
          assert.equal(uploads, 1, 'the one upload must still be held');
          assert.equal((await aboutOf(BOOKS)).value.picture, undefined, 'no picture may be stored yet');
          letGo();
          await tab.getByTestId('setup-save-and-open').click();
          await inStudio(tab, BOOKS);
          movedOnceReady(host);
          assert.match((await aboutOf(BOOKS)).value.picture ?? '', PICTURE, 'the picture must be stored once it had arrived');
        });
      } finally {
        letGo();
      }
    });

    await localLimb('limb 7 — a Save refused for a change made meanwhile kept what was typed and said so beside its part, and the next Save kept that change', async () => {
      const RENAMED = 'Books We Read';
      const STALL_MS = 5_000;
      await waitingTab(BOOKS, async (tab, host) => {
        const before = await aboutOf(BOOKS);
        const { description: _, ...rest } = before.value;
        await writeAbout(BOOKS, rest, before.validFrom);
        // Once armed, everything the page's socket receives waits, its answer to the Save's own read first.
        let armed = false;
        const hold = await holdFrames(tab, { stall: () => armed, stallMs: STALL_MS });
        await openSetup(tab, 'books');
        await tab.getByTestId('setup-app-description').fill('What we mean to read');
        armed = true;
        await tab.getByTestId('setup-app-save').click();
        await until(() => hold.held, (held) => held > 0, 'the answer to the page\'s read to be held', 20_000);
        const now = await aboutOf(BOOKS);
        await writeAbout(BOOKS, { ...now.value, name: RENAMED }, now.validFrom);
        assert.equal(hold.releasedBy, undefined, 'the rename must land while the read\'s answer is still held');

        const error = tab.getByTestId('setup-app').getByTestId('setup-app-error');
        await error.waitFor({ state: 'visible', timeout: 20_000 });
        console.log(`    the part said: ${await error.textContent()}`);
        assert.equal(hold.releasedBy, 'timer', 'the refusal must come once the stall is let go by its timer');
        assert.ok((hold.heldMs ?? 0) >= STALL_MS, `the stall held ${hold.heldMs} ms, under the ${STALL_MS} it set`);
        assert.equal(await tab.getByTestId('setup-app-description').inputValue(), 'What we mean to read', 'a refused Save must keep what was typed');
        assert.deepEqual((await aboutOf(BOOKS)).value, { ...rest, name: RENAMED }, 'and store nothing');
        await save(tab, 'app');
        assert.deepEqual((await aboutOf(BOOKS)).value, { ...rest, name: RENAMED, description: 'What we mean to read' });
        assert.deepEqual([...new Set(host.log)], ['failed'], `the page must have waited throughout, on a host that failed each request: ${host.log.join(', ')}`);
      });
    });

    await limb('limb 8 — /setup/nothere and /setup/no%20slug said there is no such app, linked to the account\'s page, and called no mesh node of that name', async () => {
      const tab = await page.context().newPage();
      const sent: string[] = [];
      tab.on('websocket', (ws) => ws.on('framesent', ({ payload }) => { sent.push(payload.toString()); }));
      try {
        for (const path of ['nothere', 'no%20slug']) {
          await tab.goto(setupUrl(path), { waitUntil: 'domcontentloaded' });
          const link = tab.getByTestId('setup-to-account');
          await link.waitFor({ state: 'visible', timeout: 30_000 });
          // Time for a call that should not be made. The other path spells no scope to call.
          if (path === 'nothere') await tab.waitForTimeout(1_000);
        }
        assert.deepEqual(sent.filter((f) => f.includes(`${ACCOUNT}.nothere`)), [], 'nothing may be sent to a mesh node nobody created');
        await tab.getByTestId('setup-to-account').click();
        // The account's page names each of its apps' mesh nodes, so the frames do show such a call.
        await tab.locator(`[data-testid="universe-app"][data-scope="${CRM}"]`).waitFor({ state: 'visible', timeout: 30_000 });
        await until(() => sent.some((f) => f.includes(CRM)), Boolean, 'a call to an app\'s mesh node to show in the frames');
        assert.equal(new URL(tab.url()).pathname, '/', 'the link must lead to the account\'s page');
      } finally {
        await tab.close();
      }
    });

    await localLimb('limb 9 — from Home, Olive\'s row led to the setup page, and Gale, invited to the app alone, waited on the platform host', async () => {
      const row = (on: Page) => homeRow(on, CRM).getByRole('button').first();
      await waitingTab(CRM, async (tab, host) => {
        await tab.goto(`${vite.viteBaseUrl}/home`, { waitUntil: 'domcontentloaded' });
        await row(tab).click({ timeout: 30_000 });
        await tab.waitForURL(setupUrl('crm'), { timeout: 30_000 });
        assert.ok(host.log.length > 0 && host.log.every((r) => r === 'failed'), `Home must have asked the host first: ${host.log.join(', ')}`);
      });

      const galeEmail = uniqueTestEmail();
      const invite = await letterLink(testToken, galeEmail, () => client.invite(CRM, [{ email: galeEmail }]));
      const gale = await acceptInviteInBrowser(browser, invite, 'Gale', vite.scopeUrl(CRM));
      const galeHost = await steerHost(gale, vite.scopeUrl(CRM));
      await gale.goto(`${vite.viteBaseUrl}/home`, { waitUntil: 'domcontentloaded' });
      await row(gale).click({ timeout: 30_000 });
      await gale.getByTestId('host-wait').waitFor({ state: 'visible', timeout: 30_000 });
      await gale.waitForTimeout(3_000);
      assert.equal(gale.url(), `${vite.viteBaseUrl}/home`, 'Gale must wait on Home');
      galeHost.answer();
      await gale.waitForURL((u) => u.origin === vite.scopeUrl(CRM), { timeout: 30_000 });
      movedOnceReady(galeHost);
      await gale.context().close();
    });
  } finally {
    owner?.dispose();
    await browser.close();
    await vite.close();
  }
  finish();
}
