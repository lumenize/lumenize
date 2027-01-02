/**
 * `AppChat` on a page: who it shows, how a post that was not stored reads, and what its line says as
 * a turn goes on.
 *
 * In the `chromium` project, because the line depends on how long ago the last signal came. Here the
 * test moves the clock, and hands the page's Client each signal as the Star would push it. A turn of
 * the real agent can't be made to fall silent. The `/live` scenario `app-chat-page` runs one.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { page as screen, userEvent } from '@vitest/browser/context';
import { effectScope, nextTick, shallowRef } from 'vue';
import { isPersonSub } from '@lumenize/mesh/client';
import { AppChat, createLumenizeUi } from '@lumenize/ui';
import { APP_CHATS_NODE_ID, buildOrgTreeView, ROOT_NODE_ID, type FactoryResult, type OrgNodes, type _File } from '@lumenize/resources/frontend';
import { stepLine, writingLine } from '@lumenize/resources/turn-liveness';
import { bootstrapFactory, pageEndpoints } from './factory-harness';
import { chatsIn, chatWith } from '../../../../packages/ui/src/chat-people';
import { useRunningTurn, type OpenChat } from '../../../../packages/ui/src/running-turn';
import { mountAsApp, unmountAll } from './mount-as-app';
import { OntologyAdminClient } from './ontology-admin';

// An invite needs a Star that has an ontology. Another test's may be there already, under the same version.
beforeAll(async () => {
  using admin = new OntologyAdminClient({ ...pageEndpoints(), ontologyVersion: 'v1' });
  await vi.waitFor(() => { expect(admin.connectionState).toBe('connected'); }, { timeout: 15_000 });
  admin.installOntology();
  await vi.waitFor(() => { expect(admin.callCompleted).toBe(true); }, { timeout: 10_000 });
});

let page: FactoryResult;
let host: HTMLElement;
beforeEach(async () => {
  page = bootstrapFactory();
  await page.ready;
  host = mountAsApp(AppChat, { plugin: createLumenizeUi({ store: page.store }) }).host;
  await untilShown('own-chat');
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  unmountAll();
  document.getElementById('lumenize-ui')?.remove();
  await page.dispose();
});

const all = (testId: string): HTMLElement[] => [...host.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`)];
const shown = (testId: string): HTMLElement | undefined => all(testId)[0];
const untilShown = (testId: string, containing = ''): Promise<HTMLElement> => vi.waitFor(() => {
  const found = all(testId).find(({ textContent }) => textContent!.includes(containing));
  expect(found, `${testId} with "${containing}"`).toBeTruthy();
  return found!;
}, { timeout: 15_000 });
const treeOf = ({ store }: FactoryResult): OrgNodes => (store.resources._OrgNode ?? {}) as unknown as OrgNodes;

/** Stand in for the write of a post, and for nothing else. The post then stays on the page, where a turn can answer it. */
function standInForWrites() {
  const transaction = vi.fn<(ops: Record<string, unknown>) => Promise<undefined>>().mockResolvedValue(undefined);
  const real = page.client.resources;
  vi.spyOn(page.client, 'resources', 'get').mockReturnValue({ ...real, transaction } as unknown as typeof real);
  return { transaction, posts: () => transaction.mock.calls.map(([ops]) => Object.keys(ops)[0]!) };
}

/** The form of the chat on show. Each chat the page has shown keeps one, and the rest are hidden. */
const formOnShow = (): Promise<HTMLFormElement> => vi.waitFor(() => {
  const found = [...host.querySelectorAll('form')].filter((form) => form.querySelector('textarea') && form.checkVisibility());
  expect(found, 'the message box').toHaveLength(1);
  return found[0]!;
}, { timeout: 15_000 });
async function type(text: string): Promise<HTMLFormElement> {
  const form = await formOnShow();
  const box = form.querySelector('textarea')!;
  box.value = text;
  box.dispatchEvent(new Event('input'));
  await nextTick();
  return form;
}
const write = async (text: string): Promise<void> => (await type(text)).querySelector<HTMLElement>('[data-testid="send-button"]')!.click();

describe('the chats a page finds in the orgTree', () => {
  // MUTATION: name a chat by its people alone, and the page shows Ann a chat that anyone may read as
  // the one of her and Bo, where the Star makes another.
  it('takes a chat that anyone may read too for another than the one of the same two people', () => {
    const node = (parent: string, ...subs: string[]) => ({
      value: { slug: 'chat', label: 'Chat', parents: [parent], grants: Object.fromEntries(subs.map((sub) => [sub, { permission: 'write' }])) },
    });
    const ann = crypto.randomUUID();
    const bo = crypto.randomUUID();
    const found = chatsIn(buildOrgTreeView({
      [APP_CHATS_NODE_ID]: node(ROOT_NODE_ID), open: node(APP_CHATS_NODE_ID, ann, bo, 'anyone'), theirs: node(APP_CHATS_NODE_ID, bo, ann),
    } as unknown as OrgNodes));
    const { key } = chatWith([{ sub: ann }, { sub: bo }]);
    expect([...found.values()].filter((one) => one.key === key).map(({ nodeId }) => nodeId)).toEqual(['theirs']);
    expect(found.get('open')!.people.map(({ sub }) => sub)).toEqual([ann, bo]);
  });
});

describe('the chat a page is given', () => {
  // MUTATIONS: call a chat missing whenever the tree lacks it, and one this page just made reads as
  // gone until the tree brings it. Never call one missing, and an old link waits for ever.
  it('is on its way until the tree has it, and missing only when there is none', async () => {
    unmountAll();
    const given = shallowRef<string>();
    host = mountAsApp(AppChat, { plugin: createLumenizeUi({ store: page.store }), props: { $: [() => ({ chat: given.value })] } }).host;
    await untilShown('own-chat');
    const said = new Set<string>();
    const watching = new MutationObserver(() => { for (const { textContent } of all('no-such-chat')) said.add(textContent!); });
    watching.observe(host, { childList: true, subtree: true, characterData: true });
    given.value = await page.client.chats.open([crypto.randomUUID()]);
    await vi.waitFor(() => { expect(shown('chat-thread') && shown('chat-name')?.textContent).toBe('Someone'); }, { timeout: 15_000 });
    expect([...said]).toEqual([]);

    given.value = crypto.randomUUID();
    await untilShown('no-such-chat', 'isn\'t here any more');
    watching.disconnect();
  });
});

describe('a chat with someone who was invited', () => {
  // MUTATIONS: show the name a Profile holds and nothing else. Ask for the node as she is picked.
  // Start the line for a post in any chat, and it says that the agent is thinking when it may not be.
  it('names them "Invited", makes no node before a post, and says nothing of the agent until it signals', async () => {
    const answer = await page.client.resources.invite([
      { email: `ruth-${crypto.randomUUID().slice(0, 8)}@lumenize-test.dev`, grants: [{ nodeId: ROOT_NODE_ID, permission: 'read' }] },
    ]);
    expect(answer.errors).toEqual([]);
    const chats = () => Object.values(treeOf(page)).filter(({ value }) => (value.parents as string[]).includes(APP_CHATS_NODE_ID)).length;
    const before = chats();
    shown('new-chat')!.click();
    const people = await vi.waitFor(() => {
      const invited = all('person').filter(({ textContent }) => textContent!.includes('Invited'));
      expect(invited.length, 'people shown as invited').toBeGreaterThan(0);
      return invited;
    }, { timeout: 15_000 });
    people.at(-1)!.querySelector('input')!.click();
    await nextTick();
    shown('people-picker')!.querySelector<HTMLButtonElement>('button.btn-primary')!.click();
    await vi.waitFor(() => { expect(shown('chat-name')!.textContent).toBe('Invited'); });
    expect(all('chat-post')).toHaveLength(0);
    expect(chats(), 'no node before a post').toBe(before);

    const { posts } = standInForWrites();
    await write('Are you coming?');
    await vi.waitFor(() => { expect(chats(), 'its node, with the post').toBe(before + 1); expect(posts()).toHaveLength(1); }, { timeout: 15_000 });
    await nextTick();
    expect(shown('post-on-its-way')!.textContent).toContain('Are you coming?');
    expect(shown('turn-line')).toBeUndefined();
    page.client.handleStreamChunk('a stream', '', posts()[0]);
    await untilShown('turn-line', 'is thinking…');
  });
});

describe('whom a new chat offers', () => {
  // The page's own person administers the workspace, so without `people-from` they are offered everyone.
  // MUTATIONS: take no notice of `people-from`. Work the list out as for someone with no dominion.
  it('is everyone for an admin of the workspace, and only the people of the node that `people-from` names', async () => {
    const [ours, theirs] = [crypto.randomUUID(), crypto.randomUUID()];
    for (const id of [ours, theirs]) await page.client.orgTree.ensureNode(id, ROOT_NODE_ID, `wedding-${id.slice(0, 8)}`, 'A wedding');
    const { errors } = await page.client.resources.invite([ours, theirs].map((nodeId) =>
      ({ email: `ruth-${nodeId.slice(0, 8)}@lumenize-test.dev`, grants: [{ nodeId, permission: 'read' as const }] })));
    expect(errors).toEqual([]);
    /** Everyone else granted one of these nodes. Other tests' people are in the tree too. */
    const grantedAt = (...nodeIds: string[]) => new Set(nodeIds.flatMap((nodeId) => Object.keys(treeOf(page)[nodeId]?.value.grants ?? {}))
      .filter((sub) => isPersonSub(sub) && sub !== page.client.claims!.sub)).size;
    await vi.waitFor(() => { expect([grantedAt(ours), grantedAt(theirs)]).toEqual([1, 1]); }, { timeout: 15_000 });
    const offered = async (props: Record<string, unknown>): Promise<number> => {
      unmountAll();
      host = mountAsApp(AppChat, { plugin: createLumenizeUi({ store: page.store }), props }).host;
      await untilShown('own-chat');
      shown('new-chat')!.click();
      await untilShown('person');
      return all('person').length;
    };
    expect(await offered({})).toBe(grantedAt(...Object.keys(treeOf(page))));
    // The root is above it, and so is whoever another test granted that.
    expect(await offered({ peopleFrom: ours })).toBe(grantedAt(ours, ROOT_NODE_ID));
  });
});

describe('a chat the person leaves for another', () => {
  // MUTATIONS: keep one box for whichever chat shows, and the post is never sent. Send it to the chat
  // on show. Keep the box inside the part that a chat nobody can read takes away.
  it('still sends the post whose file was uploading, and keeps what was half written in each', async () => {
    unmountAll();
    const given = shallowRef<string>();
    let stored!: (file: _File) => void;
    vi.spyOn(page.client.resources.files, 'upload').mockReturnValue(new Promise((resolve) => { stored = resolve; }));
    const { transaction } = standInForWrites();
    host = mountAsApp(AppChat, { plugin: createLumenizeUi({ store: page.store }), props: { $: [() => ({ chat: given.value })] } }).host;
    await untilShown('own-chat');
    const mine = await page.client.chats.open([]);
    const other = await page.client.chats.open([crypto.randomUUID()]);
    await vi.waitFor(() => { expect(treeOf(page)[other]).toBeTruthy(); }, { timeout: 15_000 });

    const form = await type('Look at this');
    const files = new DataTransfer();
    files.items.add(new File(['eggs'], 'list.txt', { type: 'text/plain' }));
    const picker = form.querySelector<HTMLInputElement>('input[type="file"]')!;
    picker.files = files.files;
    picker.dispatchEvent(new Event('change'));
    await nextTick();
    form.querySelector<HTMLElement>('[data-testid="send-button"]')!.click();
    await nextTick();
    expect(transaction, 'nothing is sent before the bytes are stored').not.toHaveBeenCalled();

    given.value = other;
    await vi.waitFor(() => { expect(shown('chat-name')!.textContent).toBe('Someone'); });
    await type('Are you');
    given.value = crypto.randomUUID();
    await untilShown('no-such-chat', 'isn\'t here any more');
    given.value = other;
    await vi.waitFor(async () => { expect((await formOnShow()).querySelector('textarea')!.value).toBe('Are you'); });
    const file = { __lmz: 'file', fileId: crypto.randomUUID(), name: 'list.txt', type: 'text/plain', size: 4 } as unknown as _File;
    stored(file);
    await vi.waitFor(() => { expect(transaction).toHaveBeenCalledTimes(1); });
    expect(Object.values(transaction.mock.calls[0]![0])).toEqual([expect.objectContaining({ nodeId: mine, value: { content: 'Look at this', attachments: [file] } })]);
    expect(all('post-on-its-way'), 'her post is in the other chat').toHaveLength(0);
    given.value = undefined;
    await untilShown('post-on-its-way', 'Look at this');
    expect((await formOnShow()).querySelector('textarea')!.value).toBe('');
  });
});

describe('a chat whose orgTree node was deleted, and then made again', () => {
  // MUTATIONS: take a chat's id without asking whether the tree has it, and the post that is sent again
  // goes to the node that is gone. Keep the chat as it was first shown, and the last goes to the second.
  it('sends the next post to the new node, and the one that failed too', async () => {
    unmountAll();
    const given = shallowRef<string>();
    const { transaction } = standInForWrites();
    host = mountAsApp(AppChat, { plugin: createLumenizeUi({ store: page.store }), props: { $: [() => ({ chat: given.value })] } }).host;
    await untilShown('own-chat');
    const friend = crypto.randomUUID();
    const opened = async (): Promise<string> => {
      const id = await page.client.chats.open([friend]);
      await vi.waitFor(() => { expect(treeOf(page)[id]).toBeTruthy(); }, { timeout: 15_000 });
      given.value = id;
      await vi.waitFor(() => { expect(shown('chat-name')?.textContent).toBe('Someone'); }, { timeout: 15_000 });
      return id;
    };
    const nodes = () => transaction.mock.calls.flatMap(([ops]) => Object.values(ops)).map((op) => (op as { nodeId: string }).nodeId);

    const first = await opened();
    transaction.mockRejectedValueOnce(new Error('the network is down'));
    await write('Are you coming?');
    await untilShown('post-error', 'the network is down');
    await page.client.orgTree.deleteNode(first);
    await untilShown('no-such-chat');
    const second = await opened();
    expect(second).not.toBe(first);
    await write('Hello?');
    await vi.waitFor(() => { expect(nodes()).toEqual([first, second]); });
    (await untilShown('post-error')).parentElement!.querySelector('button')!.click();
    await vi.waitFor(() => { expect(nodes()).toEqual([first, second, second]); });

    // Another node may hold a chat of the same two people, and a post goes to the one on show.
    const third = crypto.randomUUID();
    const { value } = treeOf(page)[second]!;
    await page.client.orgTree.ensureNode(third, APP_CHATS_NODE_ID, third.slice(0, 8), value.label as string,
      Object.entries(value.grants as Record<string, { permission: 'write' }>).map(([sub, { permission }]) => ({ sub, permission })));
    await vi.waitFor(() => { expect(treeOf(page)[third]).toBeTruthy(); }, { timeout: 15_000 });
    given.value = third;
    await untilShown('own-chat');
    await vi.waitFor(() => { expect(shown('chat-name')?.textContent).toBe('Someone'); });
    await write('And here?');
    await vi.waitFor(() => { expect(nodes()).toEqual([first, second, second, third]); });
  });
});

describe('the message box of the chat on show', () => {
  // MUTATIONS: disable the box while a post goes out, and focus falls to the page. Leave the box
  // with its placeholder alone to name it.
  it('is called "Message", and keeps focus as posts go out one after another', async () => {
    const { posts } = standInForWrites();
    const box = (await formOnShow()).querySelector('textarea')!;
    await expect.element(screen.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible();
    await userEvent.type(box, 'Is there milk?{Enter}');
    await vi.waitFor(() => { expect(posts()).toHaveLength(1); });
    await vi.waitFor(() => { expect(box.value).toBe(''); });
    await userEvent.keyboard('And eggs?{Enter}');
    await vi.waitFor(() => { expect(posts()).toHaveLength(2); });
    expect(document.activeElement).toBe(box);
  });
});

describe('a post that was not stored', () => {
  // MUTATIONS: drop the post when its write fails. Give the second try an id of its own.
  it('says why, and goes out again under the same id', async () => {
    const { transaction, posts } = standInForWrites();
    transaction.mockRejectedValueOnce(new Error('No answer within 30000 ms'));
    await write('Is there milk?');
    await untilShown('post-error', 'Not sent: No answer within 30000 ms');
    expect(shown('turn-line'), 'nothing was asked, so nobody is thinking').toBeUndefined();
    shown('post-on-its-way')!.querySelector('button')!.click();
    await untilShown('turn-line', 'is thinking…');
    expect(shown('post-error')).toBeUndefined();
    expect(posts()).toHaveLength(2);
    expect(posts()[1]).toBe(posts()[0]);
  });
});

describe('the line under the last post, while a turn runs', () => {
  const says = () => shown('turn-line')?.textContent;
  const pulsing = () => shown('turn-pulse')?.classList.contains('animate-pulse');
  const pass = async (ms: number): Promise<void> => { vi.advanceTimersByTime(ms); await nextTick(); };

  // MUTATIONS: count the ten seconds from the start of the turn. Let what the stream said last
  // outrank the silence. Keep the pulse going without signals. Draw a reply as Markdown while it streams.
  it('shows each row in its turn, on a clock that the test moves', async () => {
    const { posts } = standInForWrites();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    await write('Five dinners, please.');
    // Real time passes for the page's own work. `vi.waitFor` would move the clock on each look.
    for (let i = 0; i < 500 && !shown('turn-line'); i++) await new Promise((resolve) => { setTimeout(resolve, 10); });
    const [post] = posts();
    const signal = async (text = ''): Promise<void> => { page.client.handleStreamChunk('a stream', text, post); await nextTick(); };

    expect(says()).toMatch(/is thinking…$/);
    expect(shown('turn-clock')!.textContent).toBe('0:00');
    await signal(stepLine('Looking something up'));
    expect(says()).toBe('Looking something up');
    await signal(writingLine());
    expect(says()).toMatch(/is writing…$/);
    expect(shown('turn-words')).toBeUndefined();
    await signal('**Pie** on Monday.');
    expect(says()).toBe('');
    expect(shown('turn-words')!.textContent, 'plain text while it streams').toContain('**Pie** on Monday.');

    // Signals two seconds apart, for longer than the ten seconds.
    for (let i = 0; i < 10; i++) {
      await pass(2_000);
      expect([says(), pulsing()], `after ${2 * (i + 1)} s of signals`).toEqual(['', true]);
      await signal();
    }
    expect(shown('turn-clock')!.textContent).toBe('0:20');

    await pass(4_000);
    expect([says(), pulsing()], 'four seconds of silence').toEqual(['', false]);
    await pass(6_000);
    expect(says()).toBe('This is taking longer than usual');
    expect(shown('turn-words')!.textContent, 'the words stay').toContain('**Pie** on Monday.');
    await signal();
    expect([says(), pulsing()], 'the next signal takes it away').toEqual(['', true]);

    await pass(89_000);
    expect(says()).toBe('This is taking longer than usual');
    await pass(1_000);
    expect(says()).toBe('No reply came. Post again to ask once more.');
    expect(shown('turn-clock')).toBeUndefined();

    await write('Five dinners, please?');
    for (let i = 0; i < 500 && !/is thinking/.test(says()!); i++) await new Promise((resolve) => { setTimeout(resolve, 10); });
    expect(says(), 'a new post asks once more').toMatch(/is thinking…$/);
    expect(shown('turn-clock')!.textContent).toBe('0:00');
  });
});

describe('the turn a page keeps for the chat it shows', () => {
  // MUTATIONS: keep a stream once its reply is stored, and a page left open holds every reply twice.
  // Leave the hook in place when the chat goes. Forget what was read on a chunk that names no posts. Take any stream for the one this chat's turn sends.
  it('hears the streams that answer a post of this chat, and lets each go once its reply is stored', async () => {
    const { client } = page;
    const scope = effectScope();
    const chat = shallowRef<OpenChat>({ key: 'a chat', posts: new Set(['asked']), answered: new Set() });
    const { turn } = scope.run(() => useRunningTurn(client, () => chat.value))!;
    client.handleStreamChunk('elsewhere', 'Not for here.', 'a post of another chat');
    expect(turn.value).toBeUndefined();
    client.handleStreamChunk('here', 'Pie', 'asked');
    expect(turn.value).toMatchObject({ row: 'words', words: 'Pie' });
    expect(client.streamingProgress('here')).toBe('Pie');
    expect(turn.value?.read).toEqual([]);
    client.handleStreamChunk('here', '', 'asked', ['asked']);
    client.handleStreamChunk('here', ' and peas', 'asked');
    expect(turn.value, 'what it has read stays, on a chunk that names no posts').toMatchObject({ words: 'Pie and peas', read: ['asked'] });
    client.handleStreamChunk('here again', '', 'asked');
    expect(turn.value?.read, 'and when the turn goes on in another run').toEqual(['asked']);

    chat.value = { ...chat.value, answered: new Set(['asked']) };
    await nextTick();
    expect(turn.value).toBeUndefined();
    expect(client.streamingProgress('here'), 'the stream, once its reply is stored').toBeUndefined();
    expect(client.streamingProgress('elsewhere')).toBe('Not for here.');

    chat.value = { key: 'the next', posts: new Set(['asked next']), answered: new Set() };
    await nextTick();
    client.handleStreamChunk('next', 'Stew', 'asked next');
    expect(turn.value?.words).toBe('Stew');
    scope.stop();
    client.handleStreamChunk('next', ' on Tuesday', 'asked next');
    expect(turn.value?.words, 'nothing more is heard once the chat has gone').toBe('Stew');
  });
});
