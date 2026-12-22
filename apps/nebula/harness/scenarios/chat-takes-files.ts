/**
 * **Studio's chat takes files: `+`, a drop and a paste each add one, the post carries them, and
 * whoever reads the post sees them** — in real browsers, by the owner and a collaborator.
 *
 * The cast: **the owner** signs the app up through the rendered form. **The collaborator** is
 * invited to the chat with the grants Studio's invite gives, and accepts in a browser of their own.
 * Each post waits for the agent's reply before the next, so each one's turn starts at its commit.
 *
 * Limbs, each isolated (`live-scenarios.md` — per limb), in the order they run:
 *
 *  1. **The owner picks a PNG with `+`, drops a Markdown file on the text box and pastes a second
 *     PNG.** Each shows as a chip, and the post that follows holds all three. *Reds when the paste
 *     handler is dropped: the post holds two.*
 *  2. **After a reload the post shows both pictures and the Markdown file's name, and the
 *     collaborator's page shows the same.** *Reds when a post's attachments are not rendered, or
 *     when the read ticket refuses a reader of the post.*
 *  3. **A file over 25 MiB shows an error on its chip, and no post is written while it is there.**
 *     *Reds when `MessageInput` sends past a failed chip.*
 *  4. **Typed text with no file still posts, and its turn starts.** The post has no `attachments`
 *     field, and the Galaxy logs the turn starting for it. *Reds when the composer refuses a post
 *     with no file, or writes an empty list.*
 *  5. **A 20 MiB file's `PUT` logs its store before the post's commit starts the turn,** read in
 *     order from the Worker's logs. A reload cannot see this, since a `PUT` that finishes late still
 *     leaves a whole file. *Reds when `upload` resolves at its ticket.*
 *  6. **An attached `.html` file and an `.svg` file run no script when clicked in the post.** Each
 *     sets a marker if its script runs: a request to `/lmz-marker` on Studio's host, and a key in
 *     its `localStorage`. The `.html` file's click saves it under its own name. *Reds when the link
 *     opens the file's bytes as a page of Studio's origin.*
 *
 * It claims its own app on a deployed target too, since the collaborator is a Registry member no
 * lease's reset removes.
 *
 * `needsContainer = false`: each turn is asked for a one-word reply, and no limb reads a build.
 */
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import { MAX_FILE_BYTES, type Snapshot, type _File } from '@lumenize/resources/client';
import type { NodeInviteAck } from '@lumenize/resources';
import { CHAT_MESSAGE_ONTOLOGY_VERSION, COLLABORATOR_GRANTS, DEFAULT_CHAT_ID, MESSAGES_NODE_ID, StudioClient } from '@lumenize/nebula/client';
import type { Galaxy } from '@lumenize/nebula';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar } from '../lib/harness';
import { scenarioApp } from '../lib/kept-apps';
import { acceptInviteInBrowser, drawPngs, invitedLink, launchChromium, bootStudioVite, instrumentedPage, openAppInBrowser } from '../lib/browser';
import { waitForReply } from '../lib/replies';
import { loggedAfter, waitForDebugLines, type DebugLine } from '../lib/stdio';
import { within } from '../lib/within';
import { refreshAccessToken } from '../../test/lib/email-login';

export const needsContainer = false;

const COMPOSER = 'Describe a change…';
const MiB = 1024 * 1024;
/** A real model's one-word reply, with the turn's queue ahead of it. */
const REPLY_TIMEOUT_MS = 240_000;
const chatQuery = { typeName: 'Message', nodeId: MESSAGES_NODE_ID, filter: { 'value.chat': DEFAULT_CHAT_ID } };
type Post = Snapshot & { id: string; value: { content?: string; attachments?: _File[] } };
type FileSpec = { name: string; mimeType: string; buffer: Buffer };

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const app = await scenarioApp(stack, 'chatfiles', testToken, 'cf');
  const galaxy = app.galaxy;
  const universe = galaxy.split('.')[0]!;
  const origin = stack.baseUrl.replace(/\/$/, '');
  console.log(`[chat-takes-files] scope: ${galaxy}`);
  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  const studioUrl = `${vite.scopeUrl(galaxy)}/`;
  const markerUrl = `${vite.scopeUrl(galaxy)}/lmz-marker`;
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
  /** Every request a page of either browser context sends to the marker's address. */
  const markers: string[] = [];
  const watch = (page: Page) => page.context().on('request', (r) => { if (r.url().startsWith(markerUrl)) markers.push(r.url()); });

  try {
    await openAppInBrowser(owner, vite.viteBaseUrl, app, { nickname: 'Ada', testToken });
    const p = owner.page;
    watch(p);
    const cookie = (await p.context().cookies()).find((c) => c.name === `__Host-refresh-token.${universe}`);
    assert.ok(cookie, "the owner's sign-up set no refresh cookie for the account");
    // The driver's page is vite's, so the invite it sends links there.
    const ownerDriver = await connectDriver({ baseUrl: vite.viteBaseUrl, origin: stack.origin }, {
      scope: galaxy, Client: StudioClient, connectTimeoutMs: 60_000,
      session: await refreshAccessToken(origin, { refreshToken: cookie.value, authScope: universe }, galaxy),
    });
    drivers.push(ownerDriver);
    using thread = ownerDriver.client.resources.subscribeCurrent(chatQuery); await thread.ready;

    /** Each post read so far, by id: a post's text never changes, so each is read once. */
    const read = new Map<string, Post>();
    /** The post whose text holds `marker`, once it has committed, or `undefined` after `timeoutMs`. */
    const postWith = async (marker: string, timeoutMs = 30_000): Promise<Post | undefined> => {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        for (const id of thread.resourceIds ?? []) {
          if (!read.has(id)) {
            const snap = await ownerDriver.client.resources.read('Message', id) as Snapshot | null;
            if (snap) read.set(id, { ...snap, id } as Post);
          }
          const post = read.get(id);
          if (post && String(post.value.content ?? '').includes(marker)) return post;
        }
        if (Date.now() > deadline) return undefined;
        await new Promise((r) => setTimeout(r, 300));
      }
    };
    const composer = (page: Page) => page.getByPlaceholder(COMPOSER);
    /** Type `text` into the owner's composer and press Enter, as a person sends. */
    const type = async (text: string) => {
      await composer(p).fill(text);
      await composer(p).press('Enter');
    };
    const openStudio = async (page: Page) => {
      if (page.url() !== studioUrl) await page.goto(studioUrl, { waitUntil: 'domcontentloaded' });
      await composer(page).waitFor({ state: 'visible', timeout: 60_000 });
    };
    /** Take every chip off the composer and empty it, so a limb starts where a person would. */
    const clearComposer = async () => {
      for (const remove of await p.getByRole('button', { name: /^Remove / }).all()) await remove.click();
      await composer(p).fill('');
    };
    /** Pick `files` through the `+` button's file chooser, as a person does. */
    const pick = async (files: FileSpec[]) => {
      const chooser = p.waitForEvent('filechooser');
      await p.getByTestId('attach-button').click();
      await (await chooser).setFiles(files);
    };
    /** Hand `file` to the text box as a drop or a paste event would. */
    const hand = (kind: 'drop' | 'paste', file: FileSpec) => p.evaluate(({ kind, name, type, b64 }) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const data = new DataTransfer();
      data.items.add(new File([bytes], name, { type }));
      const box = document.querySelector('textarea')!;
      box.dispatchEvent(kind === 'drop'
        ? new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true })
        : new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, { kind, name: file.name, type: file.mimeType, b64: file.buffer.toString('base64') });
    /** Wait for `n` chips, every one stored, then type `text` and send it with Enter. */
    const sendWith = async (text: string, n: number) => {
      await within(p.waitForFunction((n) => {
        const chips = document.querySelectorAll('[data-testid="attachment-chip"]');
        return chips.length === n && !document.querySelector('[data-testid="send-button"][aria-busy="true"]');
      }, n, { timeout: 0 }), `${n} chips, every upload finished`, 90_000);
      await type(text);
    };
    /** Send `text` with whatever chips are up, and wait for the post and the agent's reply to it. */
    const post = async (text: string, chips: number): Promise<Post> => {
      await sendWith(text, chips);
      const found = await postWith(text, 120_000);
      assert.ok(found, `no post holding "${text}" committed`);
      await waitForReply(ownerDriver, thread, found.id, REPLY_TIMEOUT_MS);
      return found;
    };
    const ask = (tag: string) => `${tag} ${crypto.randomUUID().slice(0, 8)} — reply with the single word OK and change nothing.`;
    const pngs = await drawPngs(p, 2, 48, 32);
    const picked: FileSpec = { name: 'sunset.png', mimeType: 'image/png', buffer: Buffer.from(pngs[0]!, 'base64') };
    const notes: FileSpec = { name: 'notes.md', mimeType: 'text/markdown', buffer: Buffer.from('# Notes\n\nThe app keeps a journal.\n') };
    const pasted: FileSpec = { name: 'image.png', mimeType: 'image/png', buffer: Buffer.from(pngs[1]!, 'base64') };

    // ── The collaborator, by Studio's invite to the chat, accepting in a browser of their own ────
    const cEmail = uniqueTestEmail();
    const invite = await invitedLink(testToken, cEmail, async () => {
      const ack = await ownerDriver.client.lmz.callAsync('GALAXY', galaxy,
        ownerDriver.client.ctn<Galaxy>().resources.invite(CHAT_MESSAGE_ONTOLOGY_VERSION, [{ email: cEmail, grants: COLLABORATOR_GRANTS }])) as NodeInviteAck;
      assert.deepEqual(ack, { accepted: 1, errors: [] }, `the collaborator's invite: ${JSON.stringify(ack)}`);
    });
    const c = await acceptInviteInBrowser(browser, invite, 'Cora', vite.scopeUrl(galaxy));
    watch(c);
    await openStudio(p);

    let first: Post | undefined;
    // Mutation: drop MessageInput's paste handler → the post holds two files.
    await limb('the owner picks, drops and pastes a file each, and the post holds all three', async () => {
      await pick([picked]);
      await hand('drop', notes);
      await hand('paste', pasted);
      const names = await p.getByTestId('attachment-chip').evaluateAll((els) => els.map((el) => el.getAttribute('data-name')));
      assert.deepEqual(names, [picked.name, notes.name, pasted.name], 'each file should show as a chip');
      first = await post(ask('three files'), 3);
      const held: _File[] = first.value.attachments ?? [];
      assert.deepEqual(held.map((f) => [f.name, f.type, f.size]),
        [picked, notes, pasted].map((f) => [f.name, f.mimeType, f.buffer.length]), `the post's attachments: ${JSON.stringify(held)}`);
    });

    /** The pictures' natural widths and the files' names in the bubble holding `marker`, once each picture has loaded. */
    const shownIn = (page: Page, marker: string) => within(page.waitForFunction((marker) => {
      const bubble = Array.from(document.querySelectorAll('div.chat')).find((el) => el.textContent?.includes(marker));
      if (!bubble) return false;
      const pictures = Array.from(bubble.querySelectorAll<HTMLImageElement>('[data-testid="post-picture"]'));
      if (!pictures.length || pictures.some((img) => !img.complete || img.naturalWidth === 0)) return false;
      return {
        pictures: pictures.map((img) => img.getAttribute('data-name')),
        files: Array.from(bubble.querySelectorAll('[data-testid="post-file"]')).map((a) => a.textContent?.trim()),
      };
    }, marker, { timeout: 0 }).then((h) => h.jsonValue() as Promise<{ pictures: string[]; files: string[] }>), `the post's attachments showing on ${page.url()}`, 45_000);

    // Mutation: drop the `post-attachments` block from App.vue → no picture ever shows.
    await limb('after a reload the post shows its pictures and the file\'s name, for the owner and the collaborator', async () => {
      assert.ok(first, 'needs the first limb\'s post');
      const marker = String(first.value.content);
      const expected = { pictures: [picked.name, pasted.name], files: [notes.name] };
      await p.reload({ waitUntil: 'domcontentloaded' });
      await openStudio(p);
      assert.deepEqual(await shownIn(p, marker), expected, 'the owner\'s page');
      await openStudio(c);
      assert.deepEqual(await shownIn(c, marker), expected, 'the collaborator\'s page');
    });

    // Mutation: let `send` go on past a chip that holds an error → the post is written.
    await limb('a file over 25 MiB shows an error on its chip, and no post is written while it is there', async () => {
      await clearComposer();
      await pick([{ name: 'huge.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(MAX_FILE_BYTES + MiB, 7) }]);
      const chip = p.getByTestId('attachment-chip');
      await within(chip.and(p.locator('[data-name="huge.bin"][data-error]')).waitFor({ state: 'visible', timeout: 0 }), 'the chip\'s error', 30_000);
      assert.equal(await chip.getAttribute('data-error'), `over ${MAX_FILE_BYTES / MiB} MiB`);
      const text = `too big ${crypto.randomUUID().slice(0, 8)}`;
      await type(text);
      assert.equal(await postWith(text, 4_000), undefined, 'no post should be written while a chip holds an error');
      assert.equal(await composer(p).inputValue(), text, 'the text should stay in the box');
      await p.getByRole('button', { name: 'Remove huge.bin' }).click();
      await composer(p).fill('');
    });

    // Mutation: refuse a send with no chips → no post.
    await limb('typed text with no file still posts, and its turn starts', async () => {
      await clearComposer();
      const plain = await post(ask('plain text'), 0);
      assert.equal('attachments' in plain.value, false, `a post with no file has no attachments field: ${JSON.stringify(plain.value)}`);
      await waitForDebugLines(stack, (all) => all.some((l) => isTurnStart(l, plain.id)), `the turn starting for ${plain.id}`);
    });

    // Mutation: resolve `files.upload` once its ticket arrives → the commit logs before the store.
    await limb('a 20 MiB file\'s PUT logs its store before the post\'s commit starts the turn', async () => {
      const big: FileSpec = { name: 'big.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(MAX_FILE_BYTES - 5 * MiB, 3) };
      await clearComposer();
      // The page's PUT is held back 3 s, an order the network can deliver in either venue, so a send
      // that does not wait for it commits the post first. Locally a 20 MiB PUT lands in milliseconds,
      // and the race would be chance.
      let held = 0;
      let heldMs = 0;
      const isFile = (url: URL) => url.pathname.startsWith('/files/');
      await p.route(isFile, async (route) => {
        if (route.request().method() === 'PUT') {
          held++;
          const from = performance.now();
          await new Promise((r) => setTimeout(r, 3_000));
          heldMs = performance.now() - from;
        }
        await route.continue();
      });
      // Sent at once, before the upload finishes, so `send` is what waits for it.
      await pick([big]);
      const text = ask('big file');
      await type(text);
      const found = await postWith(text, 120_000);
      assert.ok(found, 'the post with the big file should commit');
      const file = found.value.attachments?.[0];
      assert.ok(file && file.size === big.buffer.length, `the post's file: ${JSON.stringify(found.value.attachments)}`);
      const all = await waitForDebugLines(stack, (all) => all.some((l) => isStored(l, file.id)) && all.some((l) => isTurnStart(l, found.id)),
        `the store of ${file.id} and the turn starting for ${found.id}`);
      const stored = all.find((l) => isStored(l, file.id))!;
      const started = all.find((l) => isTurnStart(l, found.id))!;
      // Read once the store has logged, so the PUT has surely passed the hold, which stays up until
      // then: a send that does not wait would commit before its PUT left the page.
      await p.unroute(isFile);
      assert.ok(held >= 1 && heldMs >= 2_900, `the hold should have held the file's PUT 3 s (held ${held}, for ${Math.round(heldMs)} ms)`);
      assert.ok(loggedAfter(started, stored), `the store (${stored.at}) should log before the turn starts (${started.at})`);
      await waitForReply(ownerDriver, thread, found.id, REPLY_TIMEOUT_MS);
    });

    // Mutation: give a non-picture's blob its own type and drop `download` → the page's script runs.
    // Mutation: drop FileLink's `link.download` → the .html file is saved under its address, not its name.
    await limb('an attached .html file and an .svg file run no script when clicked in the post', async () => {
      const script = `try { localStorage.setItem('lmz-marker', '1') } catch {} new Image().src = '${markerUrl}'`;
      const page: FileSpec = { name: 'page.html', mimeType: 'text/html', buffer: Buffer.from(`<!doctype html><body><script>${script}</script>`) };
      const drawing: FileSpec = {
        name: 'drawing.svg', mimeType: 'image/svg+xml',
        buffer: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" onload="${script.replace(/'/g, '&apos;')}"><rect width="40" height="40" fill="teal"/><script>${script}</script></svg>`),
      };
      await clearComposer();
      await pick([page, drawing]);
      const marked = await post(ask('two scripts'), 2);
      const bubble = p.locator('div.chat', { hasText: String(marked.value.content) });
      const saved: string[] = [];
      p.on('download', (d) => saved.push(d.suggestedFilename()));
      // Checked after each click: a file opened as a page takes the tab, and the next click then finds nothing.
      const ranNothing = async (clicked: string) => {
        await p.waitForTimeout(3_000);
        assert.deepEqual(markers, [], `no script of an attached file should run (after clicking ${clicked})`);
        const stored = await p.evaluate(() => { try { return localStorage.getItem('lmz-marker'); } catch { return 'unreadable'; } });
        assert.equal(stored, null, `no script of an attached file should write Studio's localStorage (after clicking ${clicked})`);
        assert.equal(p.url(), studioUrl, `a click on ${clicked} should leave Studio where it was`);
      };
      await bubble.getByTestId('post-file').click();
      await ranNothing(page.name);
      await bubble.getByTestId('post-picture').click();
      await ranNothing(drawing.name);
      assert.deepEqual(saved, [page.name], 'the .html file should be saved under its own name');
    });
  } finally {
    for (const d of drivers) d.dispose();
    await vite.close();
    await browser.close();
  }
  if (failures.length) throw new Error(`${failures.length} limb(s) failed:\n  ${failures.join('\n  ')}`);
}

/** The Worker's line for a stored file's bytes. */
const isStored = (l: DebugLine, id: string) => l.namespace === 'nebula.files.store' && l.message === 'stored' && l.data.id === id;
/** The Galaxy's line for a committed post whose turn starts. */
const isTurnStart = (l: DebugLine, id: string) => l.namespace === 'nebula.Galaxy.trigger' && l.message === 'human Message committed — turn starts' && l.data.resourceId === id;
