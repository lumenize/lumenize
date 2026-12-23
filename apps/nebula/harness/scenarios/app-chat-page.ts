/**
 * **An app's chats on its own page — in browsers signed in as Sally and as Sam, with the real
 * model.**
 *
 * Jennifer's grocery app shows its lists and `<AppChat />`. Sally and Sam are personas, so Jennifer's
 * session opens both pages, each in a browser context of its own.
 *
 *  1. **The page every app starts with builds as it was seeded, and a person may post in its chat.**
 *     *Reds if the build box has no `marked`, or if the seed lacks the chat.*
 *  2. **Sally's page shows the agent's name, its picture and an opening line,** ours at first and the
 *     app's own once `_AgentSettings` has one. No orgTree node beneath `chats` grants her anything
 *     yet. *Reds if a page that only shows the chat makes a node.*
 *  3. **She asks for five dinners, and the page says what the agent is doing.** "is thinking" comes
 *     first, and words of the reply before the reply is stored. Once it is stored the line is gone,
 *     and the reply shows once. *Reds if the page's query and the one the Star streams to differ.*
 *  4. **She picks Sam from the list of people, and the tree gains no node until she adds a file.**
 *     The file's bytes are stored under the node it makes. *Reds if picking Sam makes the node.*
 *  5. **Sam's page lists that chat by Sally's name, with none of what she posted in her own.**
 *  6. **Sally asks `@agent` there for five dinners, and Sam's page shows none of the words** until the
 *     reply is stored. *Reds if the Star sends the words to a chat of two.*
 *  7. **A reload shows the chat that was open, and so does its address when Sam opens it.** *Reds if
 *     the component keeps the open chat to itself.*
 *  8. **Jennifer renames the agent, and Sally's open page shows the new name.** *Reds if the page
 *     reads the Profile once.*
 *  9. **A hostile post shows as text.** Its heading and list are elements, and its tags are not. The
 *     page raises no `securitypolicyviolation`, and sends the picture's site no request.
 *
 * What the agent answers to "The second one.", Sally's first post, is printed: the baseline lane
 * checks what the model is sent for it.
 *
 * `needsContainer = true`: the app is built twice, once as it was seeded.
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { Page } from 'playwright';
import { AGENT_SETTINGS_ID, APP_CHATS_NODE_ID, buildOrgTreeView, postsOf, type _File } from '@lumenize/resources/client';
import type { Profile } from '@lumenize/mesh/auth/profile';
import type { DevStack } from '../lib/harness';
import { treeOf } from '../lib/harness';
import { ARTIFACTS_DIR, drawPngs, launchChromium } from '../lib/browser';
import { groceryApp } from '../lib/grocery-app';
import { limbs } from '../lib/limbs';
import { until } from '../lib/until';

export const needsContainer = true;
export const bootVars = { DEBUG: 'nebula.Star' };

/** How long the real model may take over one turn. */
const TURN_MS = 180_000;

/** A line that says what the agent is doing, in words our own code holds. */
const OUR_LINE = /^(.+ is (thinking|writing)…|Looking something up|Saving a change|Inviting someone|Looking at a file|Opening a chat|This is taking longer than usual)$/;

const FOREIGN = 'pies.example';
const HOSTILE = [
  '# Dinners', '- pie\n- stew', '<script>window.hacked = 1</script>', `<img src="https://${FOREIGN}/a.png" onerror="window.hacked = 2">`,
  '[click](javascript:window.hacked=3)', `![a pie](https://${FOREIGN}/pie.png)`,
].join('\n\n');

/** What the end of a chat showed at one moment. */
interface Shown { line?: string; words?: string; posts: number }

/** From now on, note each thing the line, the words above it and the count of posts say on `page`. */
async function watchTurn(page: Page): Promise<() => Promise<Shown[]>> {
  // A string, not a function: tsx wraps a named arrow inside a function in `__name`, which the page
  // does not define.
  await page.evaluate(`(() => {
    window.__turn?.observer.disconnect();
    const text = (id) => document.querySelector('[data-testid="' + id + '"]')?.textContent ?? undefined;
    const seen = [];
    let last = '';
    const note = () => {
      const now = { line: text('turn-line'), words: text('turn-words'), posts: document.querySelectorAll('[data-testid="chat-post"]').length };
      const key = JSON.stringify(now);
      if (key !== last) { last = key; seen.push(now); }
    };
    const observer = new MutationObserver(note);
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    window.__turn = { seen, observer };
    note();
  })()`);
  return () => page.evaluate(() => (window as unknown as { __turn: { seen: Shown[] } }).__turn.seen);
}

export async function run(stack: DevStack): Promise<void> {
  const { limb, finish } = limbs();
  const browser = await launchChromium();
  const shots = resolve(ARTIFACTS_DIR, 'app-chat-page');
  mkdirSync(shots, { recursive: true });

  const say = async (page: Page, text: string): Promise<void> => {
    await page.getByPlaceholder('Write a message').fill(text);
    await page.getByTestId('send-button').click();
  };
  const posts = (page: Page) => page.getByTestId('chat-post');
  /** The agent's reply to the last post, once the page shows it: the count of posts it then has is `count`. */
  const replied = async (page: Page, count: number): Promise<string> => {
    await until(() => posts(page).count(), (n) => n >= count, `post ${count} on the page`, TURN_MS);
    return await posts(page).nth(count - 1).textContent() ?? '';
  };

  const app = await groceryApp(stack, 'chatpage', {
    onSeed: (openPage) => limb('limb 1 — the page an app starts with has the chat, and a post there is stored', async () => {
      const page = await openPage(browser, 'jennifer');
      await page.getByTestId('opening-line').waitFor({ state: 'visible', timeout: 30_000 });
      await say(page, 'Hello?');
      await posts(page).first().waitFor({ state: 'visible', timeout: 30_000 });
      console.error(`  the agent of an app with nothing in it yet: ${JSON.stringify(await replied(page, 2))}`);
      await page.context().close();
    }),
  }).catch(async (error: unknown) => { await browser.close(); throw error; });

  try {
    const { agent, sally: sallyApi, sam: samApi, jennifer } = app;
    const patchAgent = (changes: { nickname?: string; picture?: string }) =>
      app.studio.client.lmz.callAsync('PROFILE', agent, app.studio.client.ctn<Profile>().patchProfile(changes));
    /** The nodes that are chats, each with who it grants. */
    const chatNodes = async (): Promise<Array<{ id: string; people: string[] }>> => {
      const { nodes, childrenByParent } = buildOrgTreeView(await treeOf(jennifer.client, 'STAR', app.dev));
      return [...childrenByParent.get(APP_CHATS_NODE_ID) ?? []].map((id) => ({ id, people: Object.keys(nodes[id]!.value.grants).sort() }));
    };
    const chatOf = async (...people: string[]) => (await chatNodes()).find((node) => isDeepStrictEqual(node.people, people.sort()))?.id;

    const sally = await app.openPage(browser, 'sally');
    const opening = sally.getByTestId('opening-line');

    await limb('limb 2 — the agent\'s name, its picture and an opening line, and no chat of hers in the tree', async () => {
      const [png] = await drawPngs(sally, 1);
      const url = await app.studio.client.uploadPicture(new Blob([Buffer.from(png!, 'base64')], { type: 'image/png' }));
      await patchAgent({ nickname: 'Basil', picture: url });
      await until(() => opening.textContent(), (text) => !!text?.includes("I'm Basil. What can I do for you?"), 'our opening line, with the agent\'s name');
      const picture = opening.getByTestId('profile-picture');
      await until(() => picture.evaluate((img) => (img as HTMLImageElement).naturalWidth), (width) => width > 0, 'the agent\'s picture');
      assert.equal(new URL(await picture.evaluate((img) => (img as HTMLImageElement).src)).pathname, url, 'whose picture it is');

      const { resources } = app.studio.client;
      const { meta } = (await resources.read('_AgentSettings', AGENT_SETTINGS_ID))!;
      await resources.transaction({ [AGENT_SETTINGS_ID]: { op: 'update', typeName: '_AgentSettings', ifUnchangedSince: meta.validFrom, value: { openingLine: 'A crumble, or a pie?' } } });
      await sally.reload({ waitUntil: 'domcontentloaded' });
      await until(() => opening.textContent({ timeout: 30_000 }), (text) => !!text?.includes("I'm Basil. A crumble, or a pie?"), 'the app\'s own opening line');
      assert.deepEqual((await chatNodes()).filter(({ people }) => people.includes(sallyApi.sub)), [], 'the chats that grant Sally anything');
    });

    await say(sally, 'The second one.');
    console.error(`  Sally: "The second one."\n  the agent: ${JSON.stringify(await replied(sally, 2))}`);

    await limb('limb 3 — the line starts with "is thinking", words come before the reply, and then the reply shows once', async () => {
      const seen = await watchTurn(sally);
      await say(sally, 'Suggest five dinners, each with one sentence about it. Do not look anything up.');
      await replied(sally, 4);
      const all = await seen();
      const during = all.filter(({ posts: n }) => n < 4);
      const lines = during.flatMap(({ line }) => (line ? [line] : []));
      console.error(`  her page said: ${JSON.stringify([...new Set(lines)])}, over ${during.filter(({ words }) => words).length} states of the reply`);
      assert.equal(lines[0], 'Basil is thinking…', 'the first line');
      for (const line of lines) assert.match(line, OUR_LINE, 'a line of ours');
      const words = during.flatMap(({ words: said }) => (said ? [said] : []));
      assert.ok(words.length > 1, 'words of the reply must show before it is stored');
      assert.deepEqual(all.slice(during.length).filter(({ line, words: said }) => line !== undefined || said !== undefined), [], 'what is left of the turn once the reply shows');
      assert.equal(await posts(sally).count(), 4, 'her two posts and a reply to each');
    });

    let shared: string | undefined;
    await limb('limb 4 — a chat with Sam gets its node with the first file, and not before', async () => {
      const before = await chatNodes();
      await sally.getByTestId('new-chat').click();
      await sally.getByTestId('person').filter({ hasText: 'Sam' }).getByRole('checkbox').check();
      await sally.getByRole('button', { name: 'Open chat' }).click();
      await sally.getByTestId('chat-name').filter({ hasText: /^Sam$/ }).waitFor({ timeout: 15_000 });
      assert.equal(await posts(sally).count(), 0, 'the posts of a chat nobody has posted in');
      assert.deepEqual(await chatNodes(), before, 'the chats in the tree once Sam is picked');

      await sally.getByPlaceholder('Write a message').fill('Our list, on paper.');
      await sally.getByTestId('attach-input').setInputFiles({ name: 'list.txt', mimeType: 'text/plain', buffer: Buffer.from('eggs') });
      shared = await until(() => chatOf(sallyApi.sub, samApi.sub), (id) => id !== undefined, 'the node of the chat with Sam');
      assert.equal((await chatNodes()).length, before.length + 1, 'the tree gains one chat');
      assert.equal(await sally.getByPlaceholder('Write a message').inputValue(), 'Our list, on paper.', 'what she had typed stays');
      await until(() => sally.getByTestId('send-button').getAttribute('aria-busy'), (busy) => busy !== 'true', 'the upload');
      assert.equal(await sally.getByTestId('attachment-error').count(), 0, 'an error on the file');
      await sally.getByTestId('send-button').click();
      await posts(sally).first().waitFor({ state: 'visible', timeout: 30_000 });
      const { snapshots } = await samApi.client.resources.queryCurrent(postsOf(shared!));
      const { value, meta, resourceId } = snapshots[0]!;
      const [file] = (value as { attachments: _File[] }).attachments;
      assert.equal(file?.name, 'list.txt', 'the file on her post');
      const link = await samApi.client.resources.files.url({ id: resourceId, validFrom: meta.validFrom }, file!);
      assert.equal(await (await fetch(link)).text(), 'eggs', 'the bytes, as Sam reads them');
      assert.equal(new URL(sally.url()).searchParams.get('chat'), shared, 'the chat in her address');
    });

    // A post there starts a turn, whose reply the later limbs would otherwise count among theirs.
    const afterFile = await posts(sally).count() === 0 ? 0 : await replied(sally, 2).then(() => posts(sally).count());
    const sam = await app.openPage(browser, 'sam');
    await limb('limb 5 — Sam\'s page lists the chat by Sally\'s name, with nothing from her own', async () => {
      const listed = sam.getByTestId('chat-in-list');
      await until(() => listed.allTextContents(), (names) => names.length === 1 && /Sally/.test(names[0]!), 'the chat in Sam\'s list');
      await listed.first().click();
      await until(() => posts(sam).count(), (n) => n === afterFile, 'the posts of that chat');
      assert.doesNotMatch(await sam.getByTestId('chat-thread').textContent() ?? '', /second one|five dinners/, 'what she posted in her own chat');
    });

    await limb('limb 6 — with two in the chat, Sam\'s page shows lines of ours and none of the words', async () => {
      const seen = await watchTurn(sam);
      await say(sally, '@agent suggest five dinners, each with one sentence about it. Do not look anything up.');
      await replied(sam, afterFile + 2);
      const during = (await seen()).filter(({ posts: n }) => n < afterFile + 2);
      const lines = during.flatMap(({ line }) => (line ? [line] : []));
      console.error(`  his page said: ${JSON.stringify([...new Set(lines)])}`);
      assert.ok(lines.length > 0, 'his page must say that the agent is at work');
      for (const line of lines) assert.match(line, OUR_LINE, 'a line of ours');
      assert.deepEqual(during.filter(({ words }) => words !== undefined), [], 'words of the reply on Sam\'s page before it is stored');
    });

    await limb('limb 7 — a reload shows the same chat, and so does its address when Sam opens it', async () => {
      await sally.reload({ waitUntil: 'domcontentloaded' });
      await sally.getByTestId('chat-name').filter({ hasText: /^Sam$/ }).waitFor({ timeout: 60_000 });
      await until(() => posts(sally).count(), (n) => n === afterFile + 2, 'the posts after the reload');
      const linked = await app.openPage(browser, 'sam', new URL(sally.url()).search);
      await linked.getByTestId('chat-name').filter({ hasText: /^Sally$/ }).waitFor({ timeout: 60_000 });
      await until(() => posts(linked).count(), (n) => n === afterFile + 2, 'the posts at the address');
      await linked.context().close();
    });

    await limb('limb 8 — the agent\'s new name shows on a page that is open', async () => {
      assert.match(await sally.getByTestId('own-chat').textContent() ?? '', /Basil/, 'the name before');
      await patchAgent({ nickname: 'Rosemary' });
      await sally.getByTestId('own-chat').filter({ hasText: 'Rosemary' }).waitFor({ timeout: 15_000 });
      await sally.getByTestId('chat-byline').filter({ hasText: 'Rosemary' }).first().waitFor({ timeout: 15_000 });
    });

    await limb('limb 9 — a hostile post shows as text, and asks no other site for anything', async () => {
      const asked: string[] = [];
      sally.on('request', (request) => { asked.push(request.url()); });
      await sally.evaluate(() => {
        (window as unknown as { __refused: string[] }).__refused = [];
        document.addEventListener('securitypolicyviolation', (e) => { (window as unknown as { __refused: string[] }).__refused.push(`${e.violatedDirective} ${e.blockedURI}`); });
      });
      const id = crypto.randomUUID();
      await samApi.client.resources.transaction({ [id]: { op: 'create', typeName: '_ChatMessage', nodeId: shared!, value: { content: HOSTILE } } });
      const post = sally.locator(`[data-post="${id}"]`);
      await post.waitFor({ state: 'visible', timeout: 30_000 });
      assert.equal(await post.locator('h1').textContent(), 'Dinners', 'the heading');
      assert.deepEqual(await post.locator('li').allTextContents(), ['pie', 'stew'], 'the list');
      const text = await post.textContent() ?? '';
      for (const tag of ['<script>window.hacked = 1</script>', 'onerror="window.hacked = 2">', '[click](javascript:window.hacked=3)']) assert.ok(text.includes(tag), `${tag} shows as text`);
      assert.deepEqual(await post.locator('a').evaluateAll((links) => links.map((a) => (a as HTMLAnchorElement).href)), [`https://${FOREIGN}/pie.png`], 'the links');
      // The next post it shows is the barrier: whatever this one asked for has been asked by then.
      await replied(sally, afterFile + 4);
      assert.deepEqual(await sally.evaluate(() => {
        const { hacked, __refused } = window as unknown as { hacked?: unknown; __refused: string[] };
        return { hacked, refused: __refused };
      }), { hacked: undefined, refused: [] }, 'what the page ran, and what its policy refused');
      assert.deepEqual(asked.filter((url) => new URL(url).hostname.endsWith(FOREIGN)), [], 'requests to the other site');
    });

    await sally.setViewportSize({ width: 1280, height: 860 });
    await sally.screenshot({ path: resolve(shots, 'desktop.png') });
    await sally.setViewportSize({ width: 390, height: 844 });
    await sally.screenshot({ path: resolve(shots, 'phone.png') });
    await sally.getByTestId('show-chats').click();
    await sally.screenshot({ path: resolve(shots, 'phone-chats.png') });
    console.error(`  captures: ${shots}`);
  } finally {
    app.dispose();
    await browser.close();
  }
  finish();
}
