/**
 * Studio's chat in a real browser: an owner posting there, with a Client of their own beside the page to
 * read the chat through, and a member's own Studio. Each of the owner's posts waits for the agent's
 * reply, so each has a turn of its own.
 */
import assert from 'node:assert/strict';
import type { Browser, Locator, Page } from 'playwright';
import { extractMagicLink, waitForEmail } from '@lumenize/email-test/client';
import { MESSAGES_NODE_ID, StudioClient, type TurnCall } from '@lumenize/nebula/client';
import { postsOf } from '@lumenize/resources/client';
import type { DevStack, Driver } from './harness';
import { connectDriver, NEW_HOST_TIMEOUT_MS, readDevVar } from './harness';
import { scenarioApp } from './kept-apps';
import { launchChromium, bootStudioVite, instrumentedPage, openAppInBrowser } from './browser';
import { firstPost, threadOf, waitForReply, type Reply, type StudioPost } from './replies';
import { turnCallsOf } from './turn-calls';
import { within } from './within';
import { refreshAccessToken } from '../../test/lib/email-login';

const COMPOSER = 'Describe a change…';
const chatQuery = postsOf(MESSAGES_NODE_ID);
/** Words a model is unlikely to give unprompted. */
const WORDS = ['PELICAN', 'QUOKKA', 'WALRUS', 'BADGER', 'MARMOT', 'HERON', 'TAPIR', 'OCELOT'];

export type FileSpec = { name: string; mimeType: string; buffer: Buffer };

export interface StudioChat {
  galaxy: string;
  page: Page;
  /** The owner's own Client, on the Galaxy's host. */
  owner: Driver;
  /** Pick `files` with `+`, send `text` once every upload has finished, and answer the post and the
   *  agent's reply to it. It finds its post by the text, so a text an earlier post holds throws. */
  post(text: string, files?: FileSpec[]): Promise<{ post: StudioPost; reply: Reply }>;
  callsOf(reply: Reply): Promise<TurnCall[]>;
  close(): Promise<void>;
}

export const replyText = (r: Reply): string => r.value.content;

/** One of {@link WORDS} at random, never one of `not`, so a reply cannot hold it by chance. */
export function drawWord(...not: string[]): string {
  const left = WORDS.filter((w) => !not.includes(w));
  return left[Math.floor(Math.random() * left.length)]!;
}

/** A PNG with `word` drawn on it, black on white. */
export async function pictureOf(page: Page, word: string): Promise<Buffer> {
  const png = await within(page.evaluate(async (word) => {
    const canvas = new OffscreenCanvas(480, 200);
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 480, 200);
    g.fillStyle = '#000000';
    g.font = 'bold 72px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(word, 240, 100);
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
    return btoa(String.fromCharCode(...bytes));
  }, word), 'drawing the word', 10_000);
  return Buffer.from(png, 'base64');
}

/** Sign the scenario's app up, and open its Studio. `label` and `tag` name the app, as `scenarioApp` takes them. */
export async function openStudioChat(stack: DevStack, label: string, tag: string, replyTimeoutMs = 240_000): Promise<StudioChat> {
  const testToken = readDevVar('TEST_TOKEN');
  const app = await scenarioApp(stack, label, testToken, tag);
  const galaxy = app.galaxy;
  const universe = galaxy.split('.')[0]!;
  console.log(`  scope: ${galaxy}`);
  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  let owner: Driver | undefined;
  const close = async () => {
    owner?.dispose();
    await vite.close();
    await browser.close();
  };
  try {
    const signedUp = await instrumentedPage(browser);
    await openAppInBrowser(signedUp, vite.viteBaseUrl, app, { nickname: 'Ada', testToken });
    const page = signedUp.page;
    const cookie = (await page.context().cookies()).find((c) => c.name === `__Host-refresh-token.${universe}`);
    assert.ok(cookie, "the owner's sign-up set no refresh cookie for the account");
    const driver = owner = await connectDriver({ baseUrl: vite.viteBaseUrl, origin: stack.origin }, {
      scope: galaxy, Client: StudioClient, connectTimeoutMs: 60_000,
      session: await refreshAccessToken(stack.baseUrl.replace(/\/$/, ''), { refreshToken: cookie.value, authScope: universe }, galaxy),
    });
    const thread = driver.client.resources.subscribeCurrent(chatQuery);
    await within(thread.ready, 'the chat subscription');
    const composer = page.getByPlaceholder(COMPOSER);
    await page.goto(`${vite.scopeUrl(galaxy)}/`, { waitUntil: 'domcontentloaded' });
    await composer.waitFor({ state: 'visible', timeout: 60_000 });

    return {
      galaxy, page, owner: driver,
      post: async (text, files = []) => {
        assert.ok(!(await threadOf(driver.client)).some(({ value }) => value.content.includes(text)), `an earlier message holds "${text}", so its reply would be taken for this post's`);
        if (files.length > 0) {
          const chooser = page.waitForEvent('filechooser');
          await page.getByTestId('attach-button').click();
          await (await chooser).setFiles(files);
          await within(page.waitForFunction((n) => document.querySelectorAll('[data-testid="attachment-chip"]').length === n
            && !document.querySelector('[data-testid="send-button"][aria-busy="true"]'), files.length, { timeout: 0 }),
          `${files.length} chips, every upload finished`, 90_000);
        }
        await composer.fill(text);
        await composer.press('Enter');
        const found = await firstPost(driver, thread, ({ value }) => value.content.includes(text), `no post holding "${text}" committed`, 120_000);
        assert.equal(found.value.attachments?.length ?? 0, files.length, `the post's attachments: ${JSON.stringify(found.value.attachments)}`);
        return { post: found, reply: await waitForReply(driver, thread, found.id, replyTimeoutMs) };
      },
      callsOf: (reply) => turnCallsOf(driver.client, reply.id),
      close: async () => { thread[Symbol.dispose](); await close(); },
    };
  } catch (e) {
    await close();
    throw e;
  }
}

/**
 * Sign the member at `email` in with a real emailed link, in a page of `browser`, and open the Studio of
 * the app at `scope`. Given `watch`, it runs on the page before that page loads anything, so a watch it sets
 * sees all that Studio ever showed.
 */
export async function signInToStudio(
  browser: Browser, vite: { viteBaseUrl: string; scopeUrl(scope: string): string }, scope: string, email: string, watch?: (page: Page) => Promise<void>,
): Promise<{ page: Page; composer: Locator }> {
  const { page } = await instrumentedPage(browser);
  await watch?.(page);
  await page.goto(`${vite.viteBaseUrl}/auth/login`, { waitUntil: 'domcontentloaded' });
  // `_scopeless`: the login request names no scope, so its mail carries no scope tag.
  const waiter = waitForEmail({ testToken: readDevVar('TEST_TOKEN'), instance: '_scopeless', to: email, timeout: 120_000 });
  let link: string;
  try {
    await page.getByPlaceholder('you@example.com').fill(email);
    await page.getByRole('button', { name: /Email me a link/ }).click();
    link = extractMagicLink(await waiter.emailPromise);
  } finally {
    waiter.cleanup();
  }
  await page.goto(link, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('link-continue').click();
  // Continue consumes the link and leaves its page, for Home or straight for the member's one app.
  await page.waitForURL((u) => !u.pathname.includes('magic-link'), { timeout: NEW_HOST_TIMEOUT_MS });
  if (new URL(page.url()).origin !== vite.scopeUrl(scope)) await page.goto(`${vite.scopeUrl(scope)}/`, { waitUntil: 'domcontentloaded' });
  const composer = page.getByPlaceholder(COMPOSER);
  await composer.waitFor({ state: 'visible', timeout: NEW_HOST_TIMEOUT_MS });
  return { page, composer };
}

/** What the line under a chat's thread says of a turn at work, and the posts drawn above it. A part it does
 *  not show is empty, or 0. */
export interface TurnLineNow { says: string; clock: string; steps: number; latest: string; posts: string[] }

/** Read that line in one go, since a turn changes its parts together and may take the line away between two reads. */
export async function turnLineNow(page: Page): Promise<TurnLineNow> {
  const { parts: [says, clock, steps, latest], posts } = await page.evaluate(() => ({
    parts: ['turn-line', 'turn-clock', 'turn-steps', 'turn-latest'].map((id) => document.querySelector(`[data-testid="${id}"]`)?.textContent?.trim() ?? ''),
    posts: Array.from(document.querySelectorAll('[data-testid="chat-post"]'), (post) => post.getAttribute('data-post') ?? ''),
  }));
  return { says: says!, clock: clock!, steps: parseInt(steps!, 10) || 0, latest: latest!, posts };
}

/** One look at that line, and how many seconds after the looking began. */
export type TurnLineLook = Omit<TurnLineNow, 'posts'> & { after: number };

/**
 * Look at the line twice a second until `reply` comes, and answer every look the page gave before it drew
 * that reply. The page may draw it, and take the line away, before whoever waits for it hears of it.
 */
export async function turnLinesUntil(page: Page, reply: Promise<{ id: string }>): Promise<TurnLineLook[]> {
  const looks: Array<TurnLineLook & { posts: string[] }> = [];
  const began = Date.now();
  let came: string | undefined;
  let over = false;
  const settled = reply.then(({ id }) => { came = id; over = true; }, () => { over = true; });
  while (!over) {
    const after = (Date.now() - began) / 1000;
    looks.push({ ...await turnLineNow(page), after });
    await Promise.race([settled, new Promise((r) => setTimeout(r, 500))]);
  }
  return looks.filter(({ posts }) => came === undefined || !posts.includes(came)).map(({ posts: _, ...look }) => look);
}

/** What the line's clock reads, in seconds. */
export const secondsOf = ({ clock }: { clock: string }): number => { const [minutes, seconds] = clock.split(':').map(Number); return minutes! * 60 + seconds!; };

/** Require that a turn's line stood through all of `looks`, and that neither its clock nor its steps went back. */
export function requireOneTurnOn(looks: TurnLineLook[], whose: string): void {
  assert.ok(looks.length > 1, `${whose} page showed no turn at work in two looks, so it proves nothing: ${JSON.stringify(looks)}`);
  looks.forEach((now, i) => {
    assert.ok(now.says !== '' && now.clock !== '', `${whose} page must show the turn at work ${now.after.toFixed(0)} s in, and showed ${JSON.stringify(now)}`);
    const before = looks[i - 1];
    assert.ok(!before || (secondsOf(now) >= secondsOf(before) && now.steps >= before.steps),
      `neither the clock nor the steps on ${whose} page may go back: ${JSON.stringify([before, now])}`);
  });
}
