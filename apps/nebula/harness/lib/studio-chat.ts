/**
 * An owner posting from Studio in a real browser, with a Client of their own beside the page to
 * read the chat through. Each post waits for the agent's reply, so each one's turn takes up that
 * post.
 */
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import type { Snapshot, _File } from '@lumenize/resources/client';
import { DEFAULT_CHAT_ID, MESSAGES_NODE_ID, StudioClient, type TurnCall } from '@lumenize/nebula/client';
import type { DevStack, Driver } from './harness';
import { connectDriver, readDevVar } from './harness';
import { scenarioApp } from './kept-apps';
import { launchChromium, bootStudioVite, instrumentedPage, openAppInBrowser } from './browser';
import { waitForReply } from './replies';
import { turnCallsOf } from './turn-calls';
import { within } from './within';
import { refreshAccessToken } from '../../test/lib/email-login';

const COMPOSER = 'Describe a change…';
const chatQuery = { typeName: 'Message', nodeId: MESSAGES_NODE_ID, filter: { 'value.chat': DEFAULT_CHAT_ID } };
/** Words a model is unlikely to give unprompted. */
const WORDS = ['PELICAN', 'QUOKKA', 'WALRUS', 'BADGER', 'MARMOT', 'HERON', 'TAPIR', 'OCELOT'];

export type Post = Snapshot & { id: string; value: { content?: string; attachments?: _File[] } };
export type Reply = Snapshot & { id: string };
export type FileSpec = { name: string; mimeType: string; buffer: Buffer };

export interface StudioChat {
  galaxy: string;
  page: Page;
  /** The owner's own Client, on the Galaxy's host. */
  owner: Driver;
  /** Pick `files` with `+`, send `text` once every upload has finished, and answer the post and the
   *  agent's reply to it. It finds its post by the text, so a text an earlier post holds throws. */
  post(text: string, files?: FileSpec[]): Promise<{ post: Post; reply: Reply }>;
  callsOf(reply: Reply): Promise<TurnCall[]>;
  close(): Promise<void>;
}

export const replyText = (r: Snapshot): string => String((r.value as { content?: string }).content ?? '');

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

    /** The post in the chat now whose text holds `marker`. */
    const postHolding = async (marker: string): Promise<Post | undefined> => {
      for (const id of thread.resourceIds ?? []) {
        const snap = await driver.client.resources.read('Message', id) as Snapshot | null;
        if (snap && String((snap.value as { content?: string }).content ?? '').includes(marker)) return { ...snap, id } as Post;
      }
      return undefined;
    };
    /** {@link postHolding}'s, once it has committed. */
    const postWith = async (marker: string): Promise<Post> => {
      const deadline = Date.now() + 120_000;
      for (;;) {
        const held = await postHolding(marker);
        if (held) return held;
        assert.ok(Date.now() < deadline, `no post holding "${marker}" committed`);
        await new Promise((r) => setTimeout(r, 300));
      }
    };
    return {
      galaxy, page, owner: driver,
      post: async (text, files = []) => {
        assert.equal(await postHolding(text), undefined, `an earlier message holds "${text}", so its reply would be taken for this post's`);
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
        const found = await postWith(text);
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
