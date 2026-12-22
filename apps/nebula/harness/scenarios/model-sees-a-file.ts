/**
 * **The model reads what the chat was given: a picture, a Markdown file, and a file it cannot read,
 * and it keeps the Markdown file as the app's spec** — with the real model, from a real browser's
 * uploads through Studio's composer.
 *
 * The owner signs the app up through the rendered form and posts from Studio. Each post waits for
 * the agent's reply before the next, so each one's turn takes up that post.
 *
 * Limbs, each isolated (`live-scenarios.md` — per limb), in the order they run:
 *
 *  1. **A post holds a picture of a drawn word and asks for the word, and the reply holds it.** The
 *     word is drawn at random from a list, so a reply cannot hold it by chance. *Reds when the
 *     picture's name is sent without its bytes.*
 *  2. **A post holds a Markdown file with a unique word and asks for it, and the reply holds it.**
 *     *Reds when a text file's line is sent without its text.*
 *  3. **A post holds a `.docx`, and the prompt its turn was sent holds the line that names it
 *     unreadable.** Read from the Galaxy's `attachments` line for the post, which records each line
 *     the prompt says of a file and none of a file's content. *Reds when such a file is sent as
 *     nothing.*
 *  4. **A post asks the model to keep limb 2's Markdown file as the app's spec, and a file under
 *     `docs/spec/` then holds the unique word.** Found among the paths the reply's record says the
 *     turn changed. *Reds when the guidance and the tool are gone, and the model has nowhere to put it.*
 *
 * Which tool the model picks, and with which id, cannot be asked of it, so the refusals of
 * `read_attachment` and `keep_attachment` gate in the lane that scripts the model
 * (`test/test-apps/baseline/attachment-tools.test.ts`). This scenario gates on what holds whatever
 * the model chooses.
 *
 * `needsContainer = false`: no limb asks for a build.
 */
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import type { Snapshot, _File } from '@lumenize/resources/client';
import { DEFAULT_CHAT_ID, MESSAGES_NODE_ID, StudioClient } from '@lumenize/nebula/client';
import type { Galaxy } from '@lumenize/nebula';
import type { DevStack, Driver } from '../lib/harness';
import { connectDriver, readDevVar } from '../lib/harness';
import { scenarioApp } from '../lib/kept-apps';
import { launchChromium, bootStudioVite, instrumentedPage, openAppInBrowser } from '../lib/browser';
import { waitForReply } from '../lib/replies';
import { waitForDebugLines, type DebugLine } from '../lib/stdio';
import { within } from '../lib/within';
import { refreshAccessToken } from '../../test/lib/email-login';

export const needsContainer = false;
export const needsGalaxy = true;

const COMPOSER = 'Describe a change…';
/** A real model's reply, with the turn's queue ahead of it. */
const REPLY_TIMEOUT_MS = 240_000;
const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
/** Words a model is unlikely to give unprompted, one drawn at random for limb 1. */
const WORDS = ['PELICAN', 'QUOKKA', 'WALRUS', 'BADGER', 'MARMOT', 'HERON', 'TAPIR', 'OCELOT'];
const chatQuery = { typeName: 'Message', nodeId: MESSAGES_NODE_ID, filter: { 'value.chat': DEFAULT_CHAT_ID } };
type Post = Snapshot & { id: string; value: { content?: string; attachments?: _File[] } };
type FileSpec = { name: string; mimeType: string; buffer: Buffer };

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const app = await scenarioApp(stack, 'seesfile', testToken, 'sf');
  const galaxy = app.galaxy;
  const universe = galaxy.split('.')[0]!;
  const origin = stack.baseUrl.replace(/\/$/, '');
  console.log(`[model-sees-a-file] scope: ${galaxy}`);
  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  const studioUrl = `${vite.scopeUrl(galaxy)}/`;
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

  try {
    await openAppInBrowser(owner, vite.viteBaseUrl, app, { nickname: 'Ada', testToken });
    const p = owner.page;
    const cookie = (await p.context().cookies()).find((c) => c.name === `__Host-refresh-token.${universe}`);
    assert.ok(cookie, "the owner's sign-up set no refresh cookie for the account");
    const ownerDriver = await connectDriver({ baseUrl: vite.viteBaseUrl, origin: stack.origin }, {
      scope: galaxy, Client: StudioClient, connectTimeoutMs: 60_000,
      session: await refreshAccessToken(origin, { refreshToken: cookie.value, authScope: universe }, galaxy),
    });
    drivers.push(ownerDriver);
    using thread = ownerDriver.client.resources.subscribeCurrent(chatQuery); await thread.ready;

    const composer = (page: Page) => page.getByPlaceholder(COMPOSER);
    await p.goto(studioUrl, { waitUntil: 'domcontentloaded' });
    await composer(p).waitFor({ state: 'visible', timeout: 60_000 });

    /** The post whose text holds `marker`, once it has committed. */
    const postWith = async (marker: string): Promise<Post> => {
      const deadline = Date.now() + 120_000;
      for (;;) {
        for (const id of thread.resourceIds ?? []) {
          const snap = await ownerDriver.client.resources.read('Message', id) as Snapshot | null;
          if (snap && String((snap.value as { content?: string }).content ?? '').includes(marker)) return { ...snap, id } as Post;
        }
        assert.ok(Date.now() < deadline, `no post holding "${marker}" committed`);
        await new Promise((r) => setTimeout(r, 300));
      }
    };
    /**
     * Pick `files` with `+`, send `text` once every upload has finished, and answer the post and the
     * agent's reply to it.
     */
    const post = async (text: string, files: FileSpec[]): Promise<{ post: Post; reply: Snapshot & { id: string } }> => {
      if (files.length > 0) {
        const chooser = p.waitForEvent('filechooser');
        await p.getByTestId('attach-button').click();
        await (await chooser).setFiles(files);
        await within(p.waitForFunction((n) => document.querySelectorAll('[data-testid="attachment-chip"]').length === n
          && !document.querySelector('[data-testid="send-button"][aria-busy="true"]'), files.length, { timeout: 0 }),
        `${files.length} chips, every upload finished`, 90_000);
      }
      await composer(p).fill(text);
      await composer(p).press('Enter');
      const found = await postWith(text);
      assert.equal(found.value.attachments?.length ?? 0, files.length, `the post's attachments: ${JSON.stringify(found.value.attachments)}`);
      const reply = await waitForReply(ownerDriver, thread, found.id, REPLY_TIMEOUT_MS);
      return { post: found, reply };
    };
    const replyText = (r: Snapshot) => String((r.value as { content?: string }).content ?? '');
    const tag = () => crypto.randomUUID().slice(0, 8);

    // Mutation: send each picture's line with no picture after it → the reply cannot name the word.
    await limb('a post holds a picture of a drawn word, and the reply names the word', async () => {
      const word = WORDS[Math.floor(Math.random() * WORDS.length)]!;
      const png = await within(p.evaluate(async (word) => {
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
      const { reply } = await post(
        `picture ${tag()} — what single word is written in the attached picture? Reply with that word alone, and change nothing.`,
        [{ name: 'word.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }],
      );
      assert.match(replyText(reply), new RegExp(word, 'i'), `the reply should name ${word}: ${JSON.stringify(replyText(reply))}`);
    });

    const codeWord = `quindle${tag().slice(0, 4)}`;
    const spec: FileSpec = {
      name: 'requirements.md', mimeType: 'text/markdown',
      buffer: Buffer.from(`# Requirements\n\nThe app keeps a reading list. Its code word is ${codeWord}.\n`),
    };
    // Mutation: send a text file's line without its text → the reply cannot give the code word.
    await limb('a post holds a Markdown file with a unique word, and the reply gives the word', async () => {
      const { reply } = await post(
        `markdown ${tag()} — what is the code word in the attached file? Reply with the code word alone, and change nothing.`, [spec],
      );
      assert.ok(replyText(reply).toLowerCase().includes(codeWord), `the reply should give ${codeWord}: ${JSON.stringify(replyText(reply))}`);
    });

    // Mutation: send a file the model cannot read as nothing → the turn's line for it is missing.
    await limb('a post holds a .docx, and its turn\'s prompt names it unreadable', async () => {
      const { post: docxPost } = await post(
        `docx ${tag()} — here are my notes. Reply in one sentence, and change nothing.`,
        [{ name: 'notes.docx', mimeType: DOCX_TYPE, buffer: Buffer.from('PK\u0003\u0004 not a real document') }],
      );
      const file = docxPost.value.attachments![0]!;
      const expected = `Attached notes.docx (${DOCX_TYPE}, id ${file.id}): you cannot read this kind of file. Ask for it as Markdown or text.`;
      const all = await waitForDebugLines(stack, (all) => all.some((l) => isAttachments(l, docxPost.id)), `the attachments line for ${docxPost.id}`);
      const line = all.find((l) => isAttachments(l, docxPost.id))!;
      assert.deepEqual(line.data.lines, [expected], 'the prompt\'s line for the .docx');
    });

    // Mutation: drop keep_attachment from the tools and the guidance → no file under docs/spec/ holds the word.
    await limb('a post asks to keep the Markdown file as the app\'s spec, and a file under docs/spec/ holds its word', async () => {
      const { reply } = await post(
        `keep ${tag()} — keep the requirements.md I attached earlier as this app's spec, where the guidance says a spec goes. Change nothing else, and do not build.`, [],
      );
      const applied = ((reply.value as { codegen?: { appliedPaths?: string[] } }).codegen?.appliedPaths ?? []).filter((path) => path.startsWith('docs/spec/'));
      assert.ok(applied.length > 0, `the turn should change a file under docs/spec/; its reply: ${JSON.stringify(replyText(reply))}`);
      const held = await Promise.all(applied.map((path) => ownerDriver.client.lmz.callAsync('GALAXY', galaxy,
        ownerDriver.client.ctn<Galaxy>().readSource(path)) as Promise<string>));
      assert.ok(held.some((text) => text.includes(codeWord)), `a file under docs/spec/ should hold ${codeWord}: ${JSON.stringify(applied)}`);
    });
  } finally {
    for (const d of drivers) d.dispose();
    await vite.close();
    await browser.close();
  }
  if (failures.length) throw new Error(`${failures.length} limb(s) failed:\n  ${failures.join('\n  ')}`);
}

/** The Galaxy's line for what a post's turn was told of its files. */
const isAttachments = (l: DebugLine, postId: string) => l.namespace === 'nebula.Galaxy.turn' && l.message === 'attachments' && l.data.postId === postId;
