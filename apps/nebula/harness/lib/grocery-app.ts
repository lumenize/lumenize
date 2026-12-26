/**
 * Jennifer's grocery app, for the scenarios about an app's agent and its chats: two lists on one
 * shared orgTree node, a page that shows them, and Sally and Sam, who are personas.
 *
 * Each scenario claims an app of its own. A leased app's reset leaves its members behind, and a
 * chat is opened with members.
 *
 * Every step is one a person takes. Jennifer signs in by email and claims the app, writes its files
 * through Studio's own entry and builds, and invites each persona at the address its host spells.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Browser, Page } from 'playwright';
import { uniqueTestEmail } from '@lumenize/email-test/client';
import { hostOrigin, personaAddress } from '@lumenize/mesh/client';
import { APP_CHATS_NODE_ID, buildOrgTreeView, chatKeyOf, ORG_TREE_QUERY, postsOf, ROOT_NODE_ID, writtenByAgent } from '@lumenize/resources/client';
import type { _File, OrgTreePermissionTier, QueryPage } from '@lumenize/resources/client';
import type { Galaxy } from '@lumenize/nebula';
import { StudioClient, turnCalls } from '@lumenize/nebula/client';
import type { BuildReport } from '../../src/build-report';
import { buildIsClean } from '../../src/build-report';
import type { StoredRound } from '../../src/model-reply';
import { connectDriver, inviteViaMesh, readDevVar, scopeUrlOf, treeOf } from './harness';
import type { DevStack, Driver } from './harness';
import { servedOntologyVersion } from './own-app';
import { testSlug } from './test-scopes';
import { until } from './until';
import { within } from './within';
import { provisionAndLogin, refreshAccessToken, refreshCookie, refreshCookieName } from '../../test/lib/email-login';
import type { EmailSession } from '../../test/lib/email-login';

/** The orgTree node both lists are on, fixed in the app's own hook. */
export const HOUSEHOLD_NODE_ID = '5f0b6c1e-8a3d-4c52-9d7e-1b2a3c4d5e6f';

const TYPES = `/** One shopping list, such as this week's. */
export interface GroceryList {
  title: string;
}

/** One thing to buy, on one list. */
export interface Item {
  name: string;
  bought: boolean;
  list: GroceryList;
}

/** A dish the family makes. */
export interface Recipe {
  title: string;
  photo?: _File;
}
`;

const INDEX = `import type { NewOntologyVersionContext } from '@lumenize/resources/client';

export type * from './types';

// The family's lists are on one node, which each of them is granted.
export async function onNewOntologyVersion({ orgTree, rootNodeId }: NewOntologyVersionContext): Promise<void> {
  await orgTree.ensureNode('${HOUSEHOLD_NODE_ID}', rootNodeId, 'household', 'Household');
}
`;

/** The page every app starts with, and the two lists above its chat, so what it does with the chat is what the seed does. */
const PAGE = ([
  ["import { onMounted, onUnmounted, ref, watch } from 'vue';", "import { computed, onMounted, onUnmounted, ref, watch } from 'vue';"],
  ['</script>', `
import { store } from './nebula';
const node = '${HOUSEHOLD_NODE_ID}';
const lists = computed(() => store.queryCurrent({ typeName: 'GroceryList', nodeId: node }).ids ?? []);
const items = computed(() => (store.queryCurrent({ typeName: 'Item', nodeId: node }).ids ?? [])
  .map((id) => ({ id, value: store.resources.Item[id]?.value })));
</script>`],
  ['<main class="mx-auto h-dvh max-w-5xl p-4">', `<main class="mx-auto flex h-dvh max-w-6xl flex-col gap-4 p-4">
    <h1 class="text-2xl font-bold">Groceries</h1>
    <section v-for="id in lists" :key="id" data-testid="grocery-list">
      <h2 class="text-lg">{{ store.resources.GroceryList[id]?.value?.title }}</h2>
      <ul class="list-disc pl-6">
        <li v-for="item in items.filter((one) => one.value?.list === id)" :key="item.id">{{ item.value?.name }}</li>
      </ul>
    </section>`],
  ['<AppChat v-model:chat="chatId" />', '<AppChat v-model:chat="chatId" class="min-h-0 flex-1" />'],
] as const).reduce((page, [seeded, ours]) => {
  assert.equal(page.split(seeded).length, 2, `the page an app starts with holds ${JSON.stringify(seeded)} once`);
  return page.replace(seeded, () => ours);
}, readFileSync(new URL('../../container/app/src/App.vue', import.meta.url), 'utf8'));

/** How long a persona's host may take to open after its invite: the mail's round trip. */
const ACCEPT_BY_MAIL_MS = 90_000;

/** How long the real model may take over one turn. */
export const TURN_MS = 180_000;

/** One of the agent's turns: its reply, and what the rounds behind it hold. */
export interface Answered {
  /** The id of the post that was asked about, and of the agent's post that answers it. */
  post: string;
  reply: string;
  said: { content: string; answers?: string[] };
  /** Who wrote the reply, as its record has it. */
  writtenBy: string;
  rounds: StoredRound[];
  calls: ReturnType<typeof turnCalls>;
}

export interface GroceryApp {
  galaxy: string;
  /** The app's `.dev` Star. */
  dev: string;
  /** The app's agent, `agent:` and the Galaxy's name. */
  agent: string;
  /** Jennifer in Studio, and each person on the `.dev` Star's page. */
  studio: Driver<StudioClient>;
  jennifer: Driver;
  sally: Driver;
  sam: Driver;
  /** The ids of the two lists. Milk is on this week's, and nothing is on the party's. */
  lists: { thisWeek: string; party: string };
  /** The items on one list, by name. */
  itemsOn(list: string): Promise<string[]>;
  /** The same items, each with the `sub` whose claims its latest write carried. */
  writersOn(list: string): Promise<Array<{ name: string; by: string }>>;
  /** Post in a chat as `person`, with files stored at the chat's node, and answer the id of the post. */
  post(person: Driver, chat: string, content: string, attachments?: _File[]): Promise<string>;
  /** Post in a chat as `person`, and answer the agent's turn for it, once its reply is stored. */
  ask(person: Driver, chat: string, content: string, attachments?: _File[]): Promise<Answered>;
  /** The agent's turn that answered a post, once its reply is stored. One turn may answer several. */
  answerTo(chat: string, post: string): Promise<Answered>;
  /** The app's chats, or those of exactly these people. */
  chats(...subs: string[]): Promise<Array<{ id: string; people: string[] }>>;
  /** Every post in a chat, and every round of the agent's turns, as Jennifer reads them. */
  posts(chat: string): Promise<QueryPage['snapshots']>;
  rounds(): Promise<QueryPage['snapshots']>;
  /** One more persona on the `.dev` Star's page, invited and granted the household as Sally and Sam are. */
  persona(name: string): Promise<Driver>;
  /** Give a persona a list of their own, on an orgTree node where they alone hold `permission`. The
   *  word on it is nowhere else, so whoever has it has read their list. */
  ownList(person: Driver, permission: OrgTreePermissionTier, word?: string): Promise<{ nodeId: string; word: string }>;
  /** Write files, build, and answer the version the `.dev` page then carries. */
  build(files: Record<string, string>): Promise<string>;
  /**
   * A page of the app in a browser context of its own, once its Client is connected. A persona's page is opened
   * in Jennifer's browser, whose session it is, as Studio's tabs open one. Anyone else's opens with
   * the session their own sign-in set.
   */
  openPage(browser: Browser, as: 'jennifer' | 'sally' | 'sam' | Pick<EmailSession, 'refreshToken' | 'authScope'>, search?: string): Promise<Page>;
  /** Studio in a browser as Jennifer, so its agent has a tab to run code in. `studioUrl` is the page. */
  openStudio(browser: Browser, studioUrl: string): Promise<Page>;
  dispose(): void;
}

/** `onSeed` runs after a build of the Workspace as it was seeded, before anything is written to it. */
export async function groceryApp(
  stack: DevStack, label: string, { onSeed }: { onSeed?: (openPage: GroceryApp['openPage']) => Promise<void> } = {},
): Promise<GroceryApp> {
  const testToken = readDevVar('TEST_TOKEN');
  const origin = stack.baseUrl.replace(/\/$/, '');
  const galaxy = `${testSlug(label)}.groceries`;
  const dev = `${galaxy}.dev`;
  const drivers: Driver[] = [];
  const open = <D extends Driver>(connecting: Promise<D>): Promise<D> => connecting.then((driver) => { drivers.push(driver); return driver; });
  const dispose = (): void => { for (const driver of drivers.reverse()) driver.dispose(); };

  try {
    const { session } = await provisionAndLogin({ baseUrl: origin, scope: galaxy, email: uniqueTestEmail(), testToken, nickname: 'Jennifer' });
    const onGalaxy = await refreshAccessToken(origin, session, galaxy);
    const studio = await open(connectDriver(stack, { scope: galaxy, Client: StudioClient, session: onGalaxy }));
    const build = async (files: Record<string, string>): Promise<string> => {
      const ask = <T>(remote: unknown, timeoutMs: number) => studio.client.lmz.callAsync('GALAXY', galaxy, remote as never, { timeoutMs }) as Promise<T>;
      for (const [path, text] of Object.entries(files)) await ask(studio.client.ctn<Galaxy>().writeSource(path, text), 30_000);
      const report = await ask<BuildReport>(studio.client.ctn<Galaxy>().buildNow(), 240_000);
      assert.ok(buildIsClean(report), `the build should be clean: ${JSON.stringify(report).slice(0, 800)}`);
      const version = await servedOntologyVersion(stack, dev);
      assert.ok(version, 'the .dev page should carry the version the build landed');
      return version;
    };
    const pageOf = (persona?: string): string => persona ? hostOrigin({ kind: 'persona', persona, scope: dev }, stack.origin, stack.baseUrl) : scopeUrlOf(stack, dev);
    /** A page in a browser context of its own that holds one session. */
    const signedIn = async (browser: Browser, { authScope, refreshToken }: Pick<EmailSession, 'refreshToken' | 'authScope'>): Promise<Page> => {
      const context = await browser.newContext();
      await context.addCookies([{
        name: refreshCookieName(authScope), value: refreshToken, domain: new URL(origin).hostname, path: '/', secure: true, httpOnly: true, sameSite: 'Lax',
      }]);
      return context.newPage();
    };
    const openPage: GroceryApp['openPage'] = async (browser, as, search = '') => {
      const page = await signedIn(browser, typeof as === 'object' ? as : session);
      await page.goto(`${pageOf(as === 'sally' || as === 'sam' ? as : undefined)}/${search}`, { waitUntil: 'domcontentloaded' });
      await page.getByTestId('app-chat').waitFor({ state: 'visible', timeout: 60_000 });
      return page;
    };
    if (onSeed) {
      await build({});
      await onSeed(openPage);
    }
    const ontologyVersion = await build({ 'src/ontology/types.d.ts': TYPES, 'src/ontology/index.ts': INDEX, 'src/App.vue': PAGE });
    const jennifersDev = await refreshAccessToken(origin, session, dev);
    const jennifer = await open(connectDriver(stack, { scope: dev, ontologyVersion, session: jennifersDev }));
    const names = new Map([[jennifer, 'Jennifer']]);

    /** Invite a persona, open its page as Jennifer's browser does, and grant it the household. */
    const persona = async (name: string): Promise<Driver> => {
      const slug = name.toLowerCase();
      const invited = await inviteViaMesh(stack, jennifersDev, dev, [{ email: await personaAddress({ persona: slug, scope: dev }, stack.personaMailDomain) }]);
      assert.deepEqual(invited.errors, [], `the invite of ${name}`);
      const page = pageOf(slug);
      const refresh = () => fetch(`${origin}/auth/refresh-token`, {
        method: 'POST',
        headers: { Origin: page, Cookie: refreshCookie(session.authScope, session.refreshToken), 'Sec-Fetch-Site': 'same-site' },
      });
      let res = await refresh();
      for (const deadline = Date.now() + ACCEPT_BY_MAIL_MS; res.status === 401 && Date.now() < deadline;) {
        await res.body?.cancel();
        await new Promise((r) => setTimeout(r, 1_000));
        res = await refresh();
      }
      assert.equal(res.status, 200, `${name}'s page never opened`);
      const { access_token: accessToken, sub } = await res.json() as { access_token: string; sub: string };
      const driver = await open(connectDriver(stack, { scope: dev, ontologyVersion, session: { accessToken, sub } }));
      // A page holds the tree from the moment it connects, and the Star learns whose page it is from that.
      await within(driver.client.resources.subscribeCurrent(ORG_TREE_QUERY).ready, `${name}'s first read of the tree`);
      await driver.client.patchMyProfile({ nickname: name });
      names.set(driver, name);
      await jennifer.client.orgTree.setPermission(HOUSEHOLD_NODE_ID, sub, 'write');
      return driver;
    };
    const [sally, sam] = await Promise.all([persona('Sally'), persona('Sam')]);

    const lists = { thisWeek: crypto.randomUUID(), party: crypto.randomUUID() };
    const list = (title: string) => ({ op: 'create', typeName: 'GroceryList', nodeId: HOUSEHOLD_NODE_ID, value: { title } }) as const;
    await jennifer.client.resources.transaction({
      [lists.thisWeek]: list('This week'), [lists.party]: list('Sunday party'),
      [crypto.randomUUID()]: { op: 'create', typeName: 'Item', nodeId: HOUSEHOLD_NODE_ID, value: { name: 'Milk', bought: false, list: lists.thisWeek } },
    });
    const { resources } = jennifer.client;
    const chats: GroceryApp['chats'] = async (...subs) => {
      const { nodes, childrenByParent } = buildOrgTreeView(await treeOf(jennifer.client, 'STAR', dev));
      return [...childrenByParent.get(APP_CHATS_NODE_ID) ?? []].map((id) => ({ id, people: Object.keys(nodes[id]!.value.grants).sort() }))
        .filter(({ people }) => subs.length === 0 || chatKeyOf(people) === chatKeyOf(subs));
    };
    const posts = async (chat: string) => (await resources.queryCurrent(postsOf(chat))).snapshots;
    const post: GroceryApp['post'] = async (person, chat, content, attachments) => {
      const id = crypto.randomUUID();
      await person.client.resources.transaction({ [id]: { op: 'create', typeName: '_ChatMessage', nodeId: chat, value: { content, ...(attachments ? { attachments } : {}) } } });
      console.error(`  ${names.get(person)}: ${JSON.stringify(content)}${attachments ? ` with ${attachments.map(({ name }) => name).join(', ')}` : ''}`);
      return id;
    };
    const answerTo: GroceryApp['answerTo'] = async (chat, asked) => {
      const [reply] = await until(async () => (await posts(chat)).filter(({ meta, value }) => writtenByAgent(meta) && (value as Answered['said']).answers?.includes(asked)),
        (found) => found.length > 0, `the agent's answer to the post ${asked}`, TURN_MS);
      const said = reply!.value as Answered['said'];
      const { snapshots } = await resources.queryCurrent({ typeName: '_ChatRound', nodeId: APP_CHATS_NODE_ID, filter: { 'value.message': reply!.resourceId } });
      const calls = turnCalls(snapshots);
      console.error(`  the agent: ${JSON.stringify(said.content)}\n  its calls: ${JSON.stringify(calls.map(({ name, error }) => [name, error]))}`);
      return {
        post: asked, reply: reply!.resourceId, said, writtenBy: reply!.meta.recordedClaims.sub, calls,
        rounds: snapshots.map(({ value }) => value as unknown as StoredRound).sort((a, b) => a.index - b.index),
      };
    };
    const writersOn: GroceryApp['writersOn'] = async (id) => (await resources.queryCurrent({ typeName: 'Item', nodeId: ROOT_NODE_ID, filter: {} })).snapshots
      .filter(({ value }) => (value as { list: string }).list === id).map(({ value, meta }) => ({ name: (value as { name: string }).name, by: meta.recordedClaims.sub }));
    return {
      post, posts, chats, persona, answerTo, writersOn,
      ask: async (person, chat, content, attachments) => answerTo(chat, await post(person, chat, content, attachments)),
      rounds: async () => (await resources.queryCurrent({ typeName: '_ChatRound', nodeId: APP_CHATS_NODE_ID, filter: {} })).snapshots,
      ownList: async (person, permission, word = 'kalimba') => {
        const nodeId = crypto.randomUUID();
        const name = names.get(person)!;
        await jennifer.client.orgTree.ensureNode(nodeId, ROOT_NODE_ID, `${name.toLowerCase()}s-list`, `${name}'s list`);
        await jennifer.client.orgTree.setPermission(nodeId, person.sub, permission);
        const onIt = crypto.randomUUID();
        await person.client.resources.transaction({
          [onIt]: { op: 'create', typeName: 'GroceryList', nodeId, value: { title: `${name}'s own` } },
          [crypto.randomUUID()]: { op: 'create', typeName: 'Item', nodeId, value: { name: word, bought: false, list: onIt } },
        });
        return { nodeId, word };
      },
      galaxy, dev, agent: `agent:${galaxy}`, studio, jennifer, sally, sam, lists, build, openPage, dispose,
      openStudio: async (browser, studioUrl) => {
        const page = await signedIn(browser, session);
        await page.goto(studioUrl, { waitUntil: 'domcontentloaded' });
        await page.getByPlaceholder('Describe a change…').waitFor({ state: 'visible', timeout: 60_000 });
        return page;
      },
      itemsOn: async (id) => (await writersOn(id)).map(({ name }) => name).sort(),
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
