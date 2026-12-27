/**
 * **An app shows its pictures with `FileImage`, fetching each only near the viewport, and a person
 * without `read` sees an empty frame** — on a built app whose journal component is the one
 * `website/docs/nebula/files.md` teaches, run as written.
 *
 * The cast: **A** owns the app and signs it up through the rendered form. **B** is invited into its
 * `.dev` Star with `read` at a node beside the one the entry sits on. The build writes the page's
 * ontology and `EntryPhotos.vue` from `harness/fixtures/journal/`, the files the page's
 * `@check-example` blocks match, and an `App.vue` that shows `EntryPhotos` for the entry its address
 * names. That `App.vue` also shows any values a limb hands it, so B's page can show pictures it may
 * not read.
 *
 * Limbs, each isolated (`live-scenarios.md` — per limb), in the order they run:
 *
 *  1. **A adds forty pictures through the page's own file input.** Forty small PNGs, each a
 *     different color, go in through `<input type="file">`, and the entry then holds forty values.
 *     *Reds when the taught component's upload or transaction breaks.*
 *  2. **A fresh page asks once for the tickets of the pictures near the viewport, and the first
 *     shows.** The Star logs one `tickets` line after the page opened, naming more than none and
 *     fewer than forty reads, and the first `<img>` has a natural width above zero. *Reds when each
 *     `FileImage` asks on its own, or when every one asks at mount.*
 *  3. **A picture far below the viewport has fetched nothing.** The page's network record holds no
 *     `GET` of the last picture's id, and fewer than forty `GET`s in all. *Reds when `FileImage`
 *     fetches at mount.*
 *  4. **The last picture asks for its ticket when it is scrolled to, and shows.** The page scrolls to
 *     the last image, and its natural width is above zero. The Star logs a second `tickets` line
 *     after the scroll. *Reds when a picture is no longer watched once the first ones settle.*
 *  5. **A picture refused under an older version shows once the page holds the version that has it.**
 *     The page shows the last picture under the entry's first version, which the Star refuses with
 *     `InvalidArgumentError`, then under the version holding it, and its natural width is above
 *     zero. *Reds when `FileImage` asks only once.*
 *  6. **A picture just added shows, and its `FileImage` reports no Error.** The page writes a
 *     picture into the entry and shows the store's own value, and the write's answer is held back
 *     until the Star has refused the picture under the version from before the write. *Reds when
 *     `FileImage` emits that refusal, which an app then shows a person whose picture was saved.*
 *  7. **B sees an empty frame.** B's page shows three of the entry's values through `FileImage`.
 *     Each emits `PermissionDeniedError` and keeps a natural width of zero. *Reds when the mesh node
 *     signs a read without the tree's `read`, or when `FileImage` shows what it cannot read.*
 *  8. **A fresh page prints every picture, on the page and in a `Modal`.** It calls
 *     `loadFileImages()` and is printed to a PDF, which draws forty different pictures each time. *Reds
 *     when the build drops the styles that `Modal` carries, or when a picture far down the page is
 *     left out.*
 *
 * It claims its own app on a deployed target too, since B is a Registry member no lease's reset
 * removes.
 *
 * `needsContainer = true`: the app's ontology and components land through a build.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import { ROOT_NODE_ID, type _File } from '@lumenize/resources/client';
import type { Galaxy } from '@lumenize/nebula';
import { problemsOf } from '../../src/build-report';
import type { BuildReport } from '../../src/build-report';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar } from '../lib/harness';
import { scenarioApp } from '../lib/kept-apps';
import { acceptInviteInBrowser, drawPngs, invitedLink, openConnected, launchChromium, bootStudioVite, holdFrames, instrumentedPage, openAppInBrowser } from '../lib/browser';
import { debugLines, settleForAbsence, waitForDebugLines, type DebugLine } from '../lib/stdio';
import { within } from '../lib/within';
import { readPdf } from '../../test/chromium/paper/read-pdf';
import { refreshAccessToken } from '../../test/lib/email-login';
import type { EmailSession } from '../../test/lib/email-login';

export const needsContainer = true;

/** A container cold start and the build job fit well inside this; a hang reds the scenario. */
const BUILD_CALL_TIMEOUT_MS = 240_000;
const PICTURES = 40;

const fixture = (name: string) => readFileSync(fileURLToPath(new URL(`../fixtures/journal/${name}`, import.meta.url)), 'utf8');

/**
 * The app's page: `EntryPhotos` for the entry its address names, and the values a limb hands to
 * `__show`, each through `FileImage`, with the name of each Error a `FileImage` emits kept on
 * `window`.
 */
const APP_VUE = `<script setup lang="ts">
import { ref } from 'vue';
import { FileImage, loadFileImages, Modal } from '@lumenize/ui';
import { client, store } from './nebula';
import EntryPhotos from './components/EntryPhotos.vue';

const asked = new URLSearchParams(location.search);
const entryId = asked.get('entry');
const shown = ref<{ resource: string; validFrom: string; files: any[] } | null>(null);
const refusals: string[] = [];
/** The entry shown as the store holds it, so a write shows before it commits. */
const storeId = ref<string | null>(null);
const stored = () => (storeId.value ? store.resources.Entry[storeId.value] : undefined);
Object.assign(window, {
  __lmz: { client, store },
  __refusals: refusals,
  __loadFileImages: loadFileImages,
  __show: (resource: string, validFrom: string, files: any[]) => { shown.value = { resource, validFrom, files }; },
  __showStored: (resource: string) => { storeId.value = resource; },
});
</script>

<template>
  <main class="p-4">
    <Modal v-if="entryId && asked.has('modal')" aria-labelledby="entry-title">
      <div class="modal-box">
        <h2 id="entry-title">The entry</h2>
        <EntryPhotos :entry-id="entryId" />
      </div>
    </Modal>
    <EntryPhotos v-else-if="entryId" :entry-id="entryId" />
    <section v-if="shown" data-testid="shown" class="flex flex-col gap-2">
      <FileImage
        v-for="f in shown.files"
        :key="f.id"
        :resource="shown.resource"
        :valid-from="shown.validFrom"
        :file="f"
        :alt="f.name"
        class="h-64 w-full"
        @error="(e: Error) => refusals.push(e.name)"
      />
    </section>
    <section v-if="storeId && stored()?.value" data-testid="stored" class="flex flex-col gap-2">
      <FileImage
        v-for="f in stored().value.photos"
        :key="f.id"
        :resource="storeId"
        :valid-from="stored().meta.validFrom"
        :file="f"
        :alt="f.name"
        class="h-64 w-full"
        @error="(e: Error) => refusals.push(e.name + ': ' + e.message)"
      />
    </section>
  </main>
</template>
`;

declare global { interface Window { __lmz?: { client: any; store: any }; __refusals: string[]; __loadFileImages: () => Promise<void>; __show: (resource: string, validFrom: string, files: _File[]) => void; __showStored: (resource: string) => void } }

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const app = await scenarioApp(stack, 'images', testToken, 'fi');
  const galaxy = app.galaxy;
  const universe = galaxy.split('.')[0]!;
  const dev = `${galaxy}.dev`;
  const origin = stack.baseUrl.replace(/\/$/, '');
  console.log(`[file-image-shows] scope: ${galaxy}`);
  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  const owner = await instrumentedPage(browser);
  const drivers: Driver[] = [];
  const failures: string[] = [];
  const limb = async (name: string, body: () => Promise<void>) => {
    try {
      await body();
      console.log(`  ✓ ${name}`);
    } catch (err) {
      failures.push(`${name}: ${(err as Error).message}`);
      console.log(`  ✗ ${name}: ${(err as Error).message}`);
    }
  };
  /** Every `tickets` line the `.dev` Star logged at or after `since`, an ISO time. */
  const ticketLines = (all: DebugLine[], since: string) =>
    all.filter((l) => l.namespace === 'nebula.Resources.files' && l.message === 'tickets' && l.data.instanceName === dev && l.data.reads > 0 && l.at >= since);
  try {
    await openAppInBrowser(owner, vite.viteBaseUrl, app, { nickname: 'Ada', testToken });
    const cookie = (await owner.page.context().cookies()).find((c) => c.name === `__Host-refresh-token.${universe}`);
    assert.ok(cookie, "the owner's sign-up set no refresh cookie for the account");
    const session: EmailSession = { refreshToken: cookie.value, authScope: universe, email: app.ownerEmail, savedAt: new Date().toISOString() };
    const studio = await connectDriver(stack, { scope: galaxy, session: await refreshAccessToken(origin, session, galaxy), connectTimeoutMs: 60_000 });
    drivers.push(studio);
    const galaxyCall = <T>(chain: unknown, timeoutMs = 30_000): Promise<T> =>
      studio.client.lmz.callAsync('GALAXY', galaxy, chain as any, { timeoutMs }) as Promise<T>;
    await galaxyCall(studio.client.ctn<Galaxy>().writeSource('src/ontology/types.d.ts', fixture('types.d.ts')));
    await galaxyCall(studio.client.ctn<Galaxy>().writeSource('src/components/EntryPhotos.vue', fixture('EntryPhotos.vue')));
    await galaxyCall(studio.client.ctn<Galaxy>().writeSource('src/App.vue', APP_VUE));
    const report = await galaxyCall<BuildReport>(studio.client.ctn<Galaxy>().buildNow(), BUILD_CALL_TIMEOUT_MS);
    assert.ok(report.bundle.ran && report.bundle.ok && report.preview.refreshed,
      `the build should bundle and land: ${JSON.stringify({ preview: report.preview, problems: problemsOf(report), bundle: report.bundle }).slice(0, 800)}`);

    /** A page at `.dev`, with `search` on its address, once its client is connected. */
    const openDev = (page: Page, search = ''): Promise<Page> => openConnected(page, `${vite.scopeUrl(dev)}/${search}`);
    const a1 = await openDev(await owner.page.context().newPage());

    // The orgTree nodes: the entry's, and a sibling B is invited to. Then the entry, with no photos.
    const team = crypto.randomUUID();
    const lobby = crypto.randomUUID();
    const entry = crypto.randomUUID();
    /** The entry's first version, which holds no picture. */
    const emptyVersion = await within(a1.evaluate(async ({ team, lobby, root, entry }) => {
      const { client } = window.__lmz!;
      await client.orgTree.ensureNode(team, root, 'team', 'Team');
      await client.orgTree.ensureNode(lobby, root, 'lobby', 'Lobby');
      await client.resources.transaction({ [entry]: { op: 'create', typeName: 'Entry', nodeId: team, value: { text: 'forty colors', photos: [] } } });
      return (await client.resources.read('Entry', entry)).meta.validFrom as string;
    }, { team, lobby, root: ROOT_NODE_ID, entry }), 'A creating the nodes and the entry');

    let photos: _File[] = [];
    // Mutation: drop the transaction from the fixture's `addPhotos` → the entry never holds forty.
    await limb('A adds forty pictures through the page\'s own file input', async () => {
      const page = await openDev(await owner.page.context().newPage(), `?entry=${entry}`);
      const pngs = await drawPngs(page, PICTURES);
      const input = page.locator('input[type="file"]');
      await input.waitFor({ state: 'attached', timeout: 30_000 });
      await input.setInputFiles(pngs.map((b64, i) => ({ name: `color-${i}.png`, mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') })));
      photos = await within(page.waitForFunction(({ entry, n }) => {
        const held = window.__lmz!.store.resources.Entry[entry]?.value?.photos;
        return held?.length === n ? JSON.parse(JSON.stringify(held)) : false;
      }, { entry, n: PICTURES }, { timeout: 0 }).then((h) => h.jsonValue() as Promise<_File[]>), 'the entry holding forty pictures', 95_000);
      assert.equal(new Set(photos.map((p) => p.id)).size, PICTURES, 'each picture should have an id of its own');
      assert.ok(photos.every((p) => p.type === 'image/png' && !p.display), `small PNGs should name no display copy: ${JSON.stringify(photos[0])}`);
      await page.close();
    });
    assert.equal(photos.length, PICTURES, 'the later limbs need the forty pictures');
    const validFrom = await within(a1.evaluate(async ({ entry }) =>
      (await window.__lmz!.client.resources.read('Entry', entry)).meta.validFrom as string, { entry }), 'the version holding the forty');
    const last = photos[PICTURES - 1]!;

    // A fresh page of A's, its `GET`s of `/files/` recorded from before it loads.
    const gets: string[] = [];
    const viewer = await owner.page.context().newPage();
    viewer.on('request', (r) => {
      const id = /\/files\/([0-9a-f-]{36})/.exec(r.url())?.[1];
      if (r.method() === 'GET' && id) gets.push(id);
    });
    const openedAt = new Date().toISOString();
    await openDev(viewer, `?entry=${entry}`);
    /** The natural width of the `i`th `<img>` once it has one, or 0 after `timeoutMs`. */
    const widthOf = (page: Page, i: number, timeoutMs = 20_000) => within(page.waitForFunction((i) => {
      const img = document.querySelectorAll('img')[i] as HTMLImageElement | undefined;
      return img && img.complete && img.naturalWidth > 0 ? img.naturalWidth : false;
    }, i, { timeout: timeoutMs }).then((h) => h.jsonValue() as Promise<number>, () => 0), `the width of image ${i}`, timeoutMs + 5_000);

    // Mutation: ask for each `url`'s ticket on its own → a line of one read for each picture in view.
    // Mutation: call `url` at mount in FileImage → one line naming forty reads.
    await limb('a fresh page asks once for the tickets of the pictures near the viewport, and the first shows', async () => {
      await waitForDebugLines(stack, (all) => ticketLines(all, openedAt).length > 0, `a tickets line at ${dev}`);
      // A second tickets line, from another invocation, can arrive after this one deployed.
      await settleForAbsence();
      const all = debugLines(stack.logs());
      // Counted by when each was logged: a deployed capture can hold one line twice.
      const logged = new Set(ticketLines(all, openedAt).map((l) => l.at));
      const asked = ticketLines(all, openedAt).map((l) => l.data);
      assert.equal(logged.size, 1, `one tickets call for the pictures in view: ${JSON.stringify(asked)}`);
      const reads = asked[0]!.reads as number;
      assert.ok(reads > 0 && reads < PICTURES, `the tickets call should name the pictures in view, not ${reads} of ${PICTURES}`);
      assert.ok(await widthOf(viewer, 0) > 0, 'the first picture should show');
    });

    // Mutation: call `url` at mount in FileImage → every picture is fetched at once.
    await limb('a picture far below the viewport has fetched nothing', async () => {
      await widthOf(viewer, 0);
      await viewer.waitForTimeout(2_000);
      assert.ok(gets.length > 0, 'the pictures in view should have been fetched');
      assert.ok(!gets.includes(last.id), `the last picture was fetched before it was scrolled to (${gets.length} GETs)`);
      assert.ok(gets.length < PICTURES, `only the pictures near the viewport should be fetched, not ${gets.length}`);
    });

    // Mutation: stop watching every picture once the first callback settles some → the last never shows.
    await limb('the last picture asks for its ticket when it is scrolled to, and shows', async () => {
      const scrolledAt = new Date().toISOString();
      await viewer.locator('img').nth(PICTURES - 1).scrollIntoViewIfNeeded();
      assert.ok(await widthOf(viewer, PICTURES - 1) > 0, 'the last picture should show once scrolled to');
      assert.ok(gets.includes(last.id), 'the last picture should have been fetched once scrolled to');
      await waitForDebugLines(stack, (all) => ticketLines(all, scrolledAt).length > 0, `a second tickets line at ${dev} after the scroll`);
    });

    // The page holds an older version than the picture's, with no write of its own on the way.
    // Mutation: drop FileImage's watch on `validFrom` → the picture refused under the older version stays empty.
    await limb('a picture refused under an older version shows once the page holds the version that has it', async () => {
      await viewer.evaluate(({ entry, emptyVersion, f }) => window.__show(entry, emptyVersion, [f]), { entry, emptyVersion, f: last });
      await viewer.locator('[data-testid="shown"] img').first().scrollIntoViewIfNeeded();
      await within(viewer.waitForFunction(() => window.__refusals.length >= 1, undefined, { timeout: 0 }), 'the refusal under the older version', 25_000);
      const refusals = await viewer.evaluate(() => [...window.__refusals]);
      assert.deepEqual(refusals, ['InvalidArgumentError'], `the ask naming the version with no picture: ${JSON.stringify(refusals)}`);
      await viewer.evaluate(({ entry, validFrom, f }) => window.__show(entry, validFrom, [f]), { entry, validFrom, f: last });
      assert.ok(await widthOf(viewer, PICTURES) > 0, 'the picture should show once the page holds the version that has it');
    });
    await viewer.close();

    // Mutation: throw the first refusal in `files.url` without waiting for the write → FileImage emits it.
    await limb('a picture just added shows, and its FileImage reports no Error', async () => {
      const page = await owner.page.context().newPage();
      const hold = await holdFrames(page, { hold: (f) => f.includes('"response"') && f.includes('"ok"') && f.includes('"validFrom"'), until: (f) => f.includes('holds no file'), settleMs: 1_000 });
      await openDev(page);
      const mine = crypto.randomUUID();
      await within(a1.evaluate(({ mine, team }) => window.__lmz!.client.resources.transaction({
        [mine]: { op: 'create', typeName: 'Entry', nodeId: team, value: { text: 'one picture', photos: [] } },
      }).then(() => undefined), { mine, team }), 'A creating a second entry');
      const [png] = await drawPngs(page, 1);
      await page.evaluate((id) => window.__showStored(id), mine);
      await within(page.waitForFunction((id) => !!window.__lmz!.store.resources.Entry[id]?.value, mine, { timeout: 0 }), 'the page holding the entry');
      await within(page.evaluate(async ({ mine, png, team }) => {
        const { client, store } = window.__lmz!;
        const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
        const photo = await client.resources.files.upload(new File([bytes], 'new.png', { type: 'image/png' }), { nodeId: team });
        await client.resources.transaction({ [mine]: { op: 'update', typeName: 'Entry', value: { ...store.resources.Entry[mine].value, photos: [photo] } } });
      }, { mine, png: png!, team }), 'A adding a picture', 40_000);
      assert.ok(await widthOf(page, 0) > 0, 'the new picture should show');
      // Without this the refusal may never have arrived before the commit, and the limb proves nothing.
      assert.equal(hold.releasedBy, 'until', `the write's answer should wait for the refusal: ${JSON.stringify(hold)}`);
      assert.ok(hold.held > 0, `the write's answer should have been held: ${JSON.stringify(hold)}`);
      assert.deepEqual(await page.evaluate(() => [...window.__refusals]), [], 'the Errors its FileImage emitted');
      await page.close();
    });

    // B, invited by A to `lobby` only, accepts in a browser of their own.
    const bEmail = uniqueTestEmail();
    const invite = await invitedLink(testToken, bEmail, async () => {
      const ack = await within(a1.evaluate(async ({ email, lobby }) =>
        window.__lmz!.client.resources.invite([{ email, grants: [{ nodeId: lobby, permission: 'read' }] }]), { email: bEmail, lobby }), 'A inviting B');
      assert.deepEqual(ack, { accepted: 1, errors: [] }, `the invite: ${JSON.stringify(ack)}`);
    });
    const bPage = await openDev(await acceptInviteInBrowser(browser, invite, 'Bea', vite.scopeUrl(dev)));

    // Mutation: drop the tree's `read` check from the read ticket → B's pictures show.
    await limb('B, without read, sees an empty frame', async () => {
      const shown = photos.slice(0, 3);
      await bPage.evaluate(({ entry, validFrom, shown }) => window.__show(entry, validFrom, shown), { entry, validFrom, shown });
      await within(bPage.waitForFunction((n) => window.__refusals.length >= n, shown.length, { timeout: 0 }),
        `B's ${shown.length} FileImages emitting their refusals`, 25_000);
      const refusals = await bPage.evaluate(() => [...window.__refusals]);
      assert.deepEqual(refusals, shown.map(() => 'PermissionDeniedError'), `B's refusals: ${JSON.stringify(refusals)}`);
      const frames = await bPage.evaluate(() => Array.from(document.querySelectorAll('[data-testid="shown"] img'))
        .map((img) => ({ width: (img as HTMLImageElement).naturalWidth, height: img.getBoundingClientRect().height })));
      assert.equal(frames.length, shown.length);
      assert.ok(frames.every((f) => f.width === 0 && f.height > 0), `each frame should be empty and keep its size: ${JSON.stringify(frames)}`);
    });

    // Mutation: take the print styles off `Modal` → its PDF holds the pictures of one screen.
    // Mutation: resolve `loadFileImages` at once → each PDF holds the pictures near the viewport.
    for (const where of ['page', 'modal']) {
      await limb(`a fresh page prints every picture (${where})`, async () => {
        const page = await openDev(await owner.page.context().newPage(), `?entry=${entry}&${where}`);
        await page.locator('img').nth(PICTURES - 1).waitFor({ state: 'attached', timeout: 30_000 });
        await within(page.evaluate(() => window.__loadFileImages()), 'loadFileImages', 40_000);
        const pdf = readPdf(await page.pdf({ format: 'Letter' }));
        assert.equal(pdf.pictureWidths.length, PICTURES, `the pictures the PDF draws, on ${pdf.pages} pages`);
        await page.close();
      });
    }
  } finally {
    for (const d of drivers) d.dispose();
    await vite.close();
    await browser.close();
  }
  if (failures.length) throw new Error(`${failures.length} limb(s) failed:\n  ${failures.join('\n  ')}`);
}
