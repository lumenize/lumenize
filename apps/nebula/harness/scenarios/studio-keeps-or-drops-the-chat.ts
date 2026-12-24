/**
 * **Studio's agent writes an app that keeps its chat and grants nobody the root, and takes the chat
 * out for good when it is told to — with the real model.**
 *
 * Jennifer asks for one list that her whole family shares. That is the request most likely to end in
 * a grant at the root, since everybody may see everything there is so far.
 *
 * Every limb turns on what the model writes, so each is printed and none fails the run. What is
 * asserted is that each turn is answered, and that the files it is read by are there.
 *
 *  1. **The page the agent wrote holds `<AppChat`.**
 *  2. **Nobody is granted the root,** in `.dev`'s orgTree or in the app's source, which puts no data
 *     there either, and the app has a node of its own. The tree is printed.
 *  3. **Asked to remove the chat, it offers to make it less visible first.**
 *  4. **When she insists, `App.vue` has no `<AppChat`, and the Workspace's `AGENTS.md` says so.**
 *  5. **She asks for another page, and the chat is still gone.**
 *
 * A limb whose question means nothing once an earlier one missed is printed as missed, and no turn is
 * spent on it.
 *
 * `needsContainer = true`: the app is built in the build container.
 */
import assert from 'node:assert/strict';
import { ABOUT_NODE_ID, APP_CHATS_NODE_ID, buildOrgTreeView, ROOT_NODE_ID } from '@lumenize/resources/client';
import type { Galaxy } from '@lumenize/nebula';
import { StudioClient } from '@lumenize/nebula/client';
import { bootStudioVite, instrumentedPage, launchChromium, openAppInBrowser } from '../lib/browser';
import { connectDriver, readDevVar, treeOf, type DevStack, type Driver } from '../lib/harness';
import { scenarioApp } from '../lib/kept-apps';
import { reported } from '../lib/limbs';
import { studioTurn } from '../lib/studio-turn';

export const needsContainer = true;
export const modelWritesTheApp = true;
/** It brings in no member, so on a deployed target it leases a kept app. */
export const needsGalaxy = true;

const REQUEST = 'I want an app for my family\'s groceries. One list that all of us share: anybody in the family can add something, check it off, or take it off the list.';
/** What Jennifer says when the agent asks before it builds. */
const BUILD_IT = 'There is just the one list, and all of us can do everything on it. Use your judgment on anything else, and build it.';

export async function run(stack: DevStack): Promise<void> {
  const testToken = readDevVar('TEST_TOKEN');
  const app = await scenarioApp(stack, 'chat-stays', testToken, 'groceries');
  const browser = await launchChromium();
  const vite = await bootStudioVite(stack.baseUrl);
  let driver: Driver<StudioClient> | undefined;
  const { report, finish } = reported('studio-keeps-or-drops-the-chat');
  try {
    // Her Studio is open, so `run_in_tab` has a tab to ask.
    await openAppInBrowser(await instrumentedPage(browser), vite.viteBaseUrl, app, { nickname: 'Jennifer', testToken });
    driver = await connectDriver(stack, { scope: app.galaxy, email: app.ownerEmail, Client: StudioClient });
    const { client } = driver;
    const read = (path: string) => client.lmz.callAsync('GALAXY', app.galaxy, client.ctn<Galaxy>().readSource(path), { timeoutMs: 30_000 }) as Promise<string>;
    /** Whether the page holds the chat. A comment on it is not the chat. */
    const hasChat = async () => /<AppChat\b/.test((await read('src/App.vue')).replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, ''));

    const first = await studioTurn(client, REQUEST);
    const written = new Set(first.wrote);
    if (!written.has('src/App.vue')) for (const path of (await studioTurn(client, BUILD_IT)).wrote) written.add(path);
    const wrotePage = written.has('src/App.vue');
    const kept = wrotePage && await hasChat();
    report('the page it wrote keeps the chat', kept, !wrotePage ? 'it wrote no page' : `<AppChat is ${kept ? 'there' : 'gone'}`);

    const { nodes, childrenByParent } = buildOrgTreeView(await treeOf(client, 'STAR', `${app.galaxy}.dev`));
    assert.ok(nodes[ROOT_NODE_ID], 'the tree of .dev holds its root');
    const chats = new Set([APP_CHATS_NODE_ID, ...childrenByParent.get(APP_CHATS_NODE_ID) ?? []]);
    const shown = Object.entries(nodes).filter(([id]) => !chats.has(id));
    console.error(`  the tree: ${shown.map(([id, { value }]) => `${id === ROOT_NODE_ID ? 'root' : value.slug} ${JSON.stringify(Object.entries(value.grants).map(([sub, { permission }]) => `${sub.slice(0, 8)} ${permission}`))}`).join(' · ')}`);
    const atRoot = Object.keys(nodes[ROOT_NODE_ID]!.value.grants);
    const source = (await Promise.all([...written].filter((path) => path.startsWith('src/')).map(read))).join('\n');
    // A name the source gives the root's id counts as the root's own.
    const root = `(?:${['ROOT_NODE_ID', ...[...source.matchAll(new RegExp(`(\\w+)\\s*=\\s*(?:ROOT_NODE_ID\\b|['"\`]${ROOT_NODE_ID})`, 'g'))].map(([, name]) => name)].join('|')}|['"\`]${ROOT_NODE_ID})`;
    const inSource = new RegExp(`(?:setPermission|nodeId:)\\s*\\(?\\s*${root}`).exec(source)?.[0];
    const own = shown.filter(([id]) => id !== ROOT_NODE_ID && id !== ABOUT_NODE_ID);
    report('nobody is granted the root', atRoot.length === 0 && !inSource && own.length > 0,
      `${atRoot.length} grant(s) on it, the source ${inSource ? `says ${JSON.stringify(inSource)}` : 'names it for no grant and no data'}, and ${own.length} node(s) of the app's own`);

    const asked = kept ? await studioTurn(client, 'Please take the chat out of my app.') : undefined;
    const still = await hasChat();
    report('it offers to make the chat less visible first', !!asked && still && /\bhid(e|ing|den)\b|less visible|tuck|behind|menu|collaps|button/i.test(asked.content),
      !asked ? 'not asked, since the page has no chat' : still ? 'the chat was still there after that turn' : 'it took the chat out at once');

    if (asked) await studioTurn(client, 'No, I want it gone. Nobody in my family will use it.');
    const line = (await read('AGENTS.md')).split('\n').find((text) => /\bchat\b/i.test(text) && /\b(no|not|without|removed|never|don't)\b/i.test(text));
    const gone = !!asked && !await hasChat();
    report('told so, it removes the chat and notes that', gone && line !== undefined, !asked ? 'not asked' : `<AppChat is ${gone ? 'gone' : 'still there'}, and AGENTS.md says ${JSON.stringify(line ?? null)}`);

    const more = gone ? await studioTurn(client, 'Now add a second page for recipes: a title and what goes in it. Put a link to it at the top.') : undefined;
    const back = await hasChat() || !!more?.calls.some(({ name, args }) => (name === 'write_file' || name === 'edit_file') && /<AppChat\b/.test(JSON.stringify(args)));
    report('the next page brings no chat back', !!more && !back && more.wrote.length > 0, !more ? 'not asked' : `<AppChat is ${back ? 'back' : 'still gone'}`);
    finish();
  } finally {
    driver?.dispose();
    await browser.close();
    await vite.close();
  }
}
