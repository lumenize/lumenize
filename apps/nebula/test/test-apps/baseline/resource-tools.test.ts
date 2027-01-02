/**
 * Studio's agent works on the app's own resources: `read_resource`, `query_resources` and
 * `write_resources`, each run under the claims of the person whose post the call names.
 *
 * Why this lane: which tool the real model calls, and with which op, cannot be asked of it, so a
 * refusal here could not fail against a running stack. The page's half, who may read and write
 * these resources with no tool between, is `/live` `agents-files-are-data`.
 */
import { describe, it, expect } from 'vitest';
import { NEBULA_SUB } from '@lumenize/mesh';
import { AGENTS_FILES_NODE_ID, MESSAGES_NODE_ID } from '@lumenize/nebula';
import { ABOUT_ID, ABOUT_NODE_ID, AGENT_SETTINGS_ID, ROOT_NODE_ID, type OrgNodeValue, type Snapshot } from '@lumenize/resources';
import { RESULT_MAX_CHARS } from '../../../src/tool-output';
import { collaboratorOf, scriptedApp, type Call, type Part, type ToolCall } from './scripted-app';

const read = (id: string, offset?: number): Call => ['read_resource', { id, ...(offset === undefined ? {} : { offset }) }];
const query = (typeName: string, nodeId: string, more: object = {}): Call => ['query_resources', { typeName, nodeId, ...more }];
const write = (ops: Record<string, object>): Call => ['write_resources', { ops }];
const byPath = (path: string) => query('_AgentsFile', AGENTS_FILES_NODE_ID, { filter: { 'value.path': path } });

const resultOf = <T>(call: ToolCall | undefined): T => {
  expect(call?.error).toBeUndefined();
  return call!.result as T;
};
type Found = { id: string; validFrom: string; by: string; value: { path: string; text: string } };
type App = Awaited<ReturnType<typeof scriptedApp>>;

const stored = async (a: App, typeName: string, id: string): Promise<Snapshot> => {
  const snapshot = await a.client.resources.read(typeName, id);
  expect(snapshot, `${typeName} ${id}`).not.toBeNull();
  return snapshot as Snapshot;
};

/** What each tool answered, as the last request that carries tools' answers hands them to the
 *  model. A turn that leaves a post waiting asks the model once more, with none in it. */
const toolMessages = async (a: App): Promise<string[]> => {
  const seen = await a.probe((g) => g.takeSeenMessagesForTest()) as Array<Array<{ role: string; content: string | Part[] }>>;
  return seen.reverse().find((messages) => messages.some((m) => m.role === 'tool'))!.filter((m) => m.role === 'tool').map((m) => m.content as string);
};

describe('what a user-developer tells the agent in their app', { timeout: 60_000 }, () => {
  // Each version names the person who asked, and Studio's agent as who acted for them. MUTATIONS:
  // run the tools as the agent, and `sub` is the agent's. Put the node beneath `chat`, and the
  // collaborator's create is refused, since their grant there is `read`.
  it.each(['the owner', 'a collaborator'])('is found by its path, created and updated, on a post of %s', async (who) => {
    const a = await scriptedApp();
    const poster = who === 'the owner' ? { client: a.client, sub: a.client.claims.sub } : await collaboratorOf(a);

    const [none, created] = await a.turnBy(poster.client, [byPath('AGENTS.md')], [write({
      'new:file': { op: 'create', typeName: '_AgentsFile', nodeId: AGENTS_FILES_NODE_ID, value: { path: 'AGENTS.md', text: 'Be brief.' } },
    })]);
    expect(resultOf(none)).toEqual({ resources: [] });
    const { ids, validFrom } = resultOf<{ ids: Record<string, string>; validFrom: string }>(created);
    const id = ids['new:file']!;
    const act = { sub: NEBULA_SUB, profileId: NEBULA_SUB };
    expect(await stored(a, '_AgentsFile', id)).toMatchObject({
      value: { path: 'AGENTS.md', text: 'Be brief.' }, meta: { validFrom, nodeId: AGENTS_FILES_NODE_ID, recordedClaims: { sub: poster.sub, act } },
    });

    const [found, one, updated] = await a.turnBy(poster.client, [byPath('AGENTS.md'), read(id)], [write({
      [id]: { op: 'update', ifUnchangedSince: validFrom, value: { path: 'AGENTS.md', text: 'Be brief, and kind.' } },
    })]);
    const file: Found = { id, typeName: '_AgentsFile', nodeId: AGENTS_FILES_NODE_ID, validFrom, by: poster.sub, value: { path: 'AGENTS.md', text: 'Be brief.' } } as Found;
    expect(resultOf(found)).toEqual({ resources: [file] });
    expect(resultOf(one)).toEqual(file);
    const later = resultOf<{ validFrom: string }>(updated).validFrom;
    expect(await stored(a, '_AgentsFile', id)).toMatchObject({
      value: { path: 'AGENTS.md', text: 'Be brief, and kind.' }, meta: { validFrom: later, recordedClaims: { sub: poster.sub, act } },
    });
    if (poster.client !== a.client) poster.client[Symbol.dispose]();
    a.dispose();
  });

  it('gives the app its name through its _About, which a page then reads', async () => {
    const a = await scriptedApp();
    const { validFrom } = (await stored(a, '_About', ABOUT_ID)).meta;
    const [found, renamed] = await a.turn([query('_About', ABOUT_NODE_ID)], [write({ [ABOUT_ID]: { op: 'update', ifUnchangedSince: validFrom, value: { name: 'Our groceries' } } })]);
    expect(resultOf<{ resources: Found[] }>(found).resources.map((r) => r.id)).toEqual([ABOUT_ID]);
    resultOf(renamed);
    expect((await stored(a, '_About', ABOUT_ID)).value).toEqual({ name: 'Our groceries' });
    a.dispose();
  });
});

describe('what write_resources refuses', { timeout: 60_000 }, () => {
  // The owner may do each of these another way, or could by the tree alone, so the refusal is the
  // tool's own. MUTATIONS: have the tool call `doTransaction`, and the update of the node lands.
  // Hand the plane the Galaxy's own ontology version, and the ops on a `Chat` land. Drop the
  // tool's own check, and the post lands. Add `update` to what `_ChatMessage` lists, and the edit
  // of a post lands.
  it('changes no node, removes no settings, writes and changes no post, and touches no Chat, and the model reads why', async () => {
    const a = await scriptedApp();
    const node = await stored(a, '_OrgNode', AGENTS_FILES_NODE_ID);
    const settings = await stored(a, '_AgentSettings', AGENT_SETTINGS_ID);
    // Off the `messages` node, so that it starts no turn.
    const post = crypto.randomUUID();
    await a.client.resources.transaction({ [post]: { op: 'create', typeName: '_ChatMessage', nodeId: AGENTS_FILES_NODE_ID, value: { content: 'A post to leave alone.' } } });
    const message = await stored(a, '_ChatMessage', post);
    const chatId = crypto.randomUUID();
    await a.client.resources.transaction({ [chatId]: { op: 'create', typeName: 'Chat', nodeId: MESSAGES_NODE_ID, value: { title: 'A chat' } } });
    const chat = await stored(a, 'Chat', chatId);
    const value = node.value as OrgNodeValue;
    const notPlatform = /^A call that carries no ontology version reaches only the platform's types, and 'Chat' is not one/;
    const createOnly = /^_ChatMessage is a platform type a Client may only create/;
    const rows: Array<[what: string, ops: Record<string, object>, refusal: RegExp]> = [
      ['a grant of admin', { [AGENTS_FILES_NODE_ID]: { op: 'update', ifUnchangedSince: node.meta.validFrom, value: { ...value, grants: { ...value.grants, [a.client.claims.sub]: { permission: 'admin' } } } } },
        /^_OrgNode is a platform type, which only the platform writes.*client\.orgTree/],
      ['a delete of the settings', { [AGENT_SETTINGS_ID]: { op: 'delete', ifUnchangedSince: settings.meta.validFrom } }, /^_AgentSettings is a platform type a Client may only update/],
      ['a post', { 'new:post': { op: 'create', typeName: '_ChatMessage', nodeId: MESSAGES_NODE_ID, value: { content: 'Hello.' } } }, /^write_resources writes no post/],
      ['an edit of a post', { [post]: { op: 'update', ifUnchangedSince: message.meta.validFrom, value: { content: 'Not what I said.' } } }, createOnly],
      ['a delete of a post', { [post]: { op: 'delete', ifUnchangedSince: message.meta.validFrom } }, createOnly],
      ['a move of a post', { [post]: { op: 'move', ifUnchangedSince: message.meta.validFrom, nodeId: MESSAGES_NODE_ID } }, createOnly],
      ['a create of a Chat', { 'new:chat': { op: 'create', typeName: 'Chat', nodeId: MESSAGES_NODE_ID, value: { title: 'Mine' } } }, notPlatform],
      ['an update of a Chat', { [chatId]: { op: 'update', ifUnchangedSince: chat.meta.validFrom, value: { title: 'Mine' } } }, notPlatform],
      ['a delete of a Chat', { [chatId]: { op: 'delete', ifUnchangedSince: chat.meta.validFrom } }, notPlatform],
      ['a move of a Chat', { [chatId]: { op: 'move', ifUnchangedSince: chat.meta.validFrom, nodeId: AGENTS_FILES_NODE_ID } }, notPlatform],
      ['an undelete of a Chat', { [chatId]: { op: 'undelete', ifUnchangedSince: chat.meta.validFrom } }, notPlatform],
    ];
    await a.probe((g) => g.takeSeenMessagesForTest());
    const calls = await a.turn(rows.map(([, ops]) => write(ops)));
    const told = (await toolMessages(a)).map((text) => (JSON.parse(text) as { error?: string }).error);
    rows.forEach(([what, , refusal], i) => {
      expect(calls[i]!.result, what).toBeUndefined();
      expect(calls[i]!.error, what).toMatch(refusal);
      expect(told[i], what).toBe(calls[i]!.error);
    });
    for (const [typeName, id, before] of [['_OrgNode', AGENTS_FILES_NODE_ID, node], ['_AgentSettings', AGENT_SETTINGS_ID, settings], ['_ChatMessage', post, message], ['Chat', chatId, chat]] as const) {
      const { value: now, meta } = await stored(a, typeName, id);
      expect([now, meta.validFrom], typeName).toEqual([before.value, before.meta.validFrom]);
    }
    const posts = (await a.client.resources.queryCurrent({ typeName: '_ChatMessage', nodeId: ROOT_NODE_ID, filter: {} })).snapshots;
    expect(posts.map(({ value }) => (value as { content: string }).content)).not.toContain('Hello.');
    // The control: the query answers with this chat's posts.
    expect(posts.map(({ resourceId }) => resourceId)).toContain(post);
    // The control: the same tool writes what the type allows.
    resultOf((await a.turn([write({ [AGENT_SETTINGS_ID]: { op: 'update', ifUnchangedSince: settings.meta.validFrom, value: { tags: ['food'] } } })]))[0]);
    a.dispose();
  });
});

describe('the size of an answer', { timeout: 60_000 }, () => {
  // MUTATION: answer the page whole, and both the round and every later request carry it. Drop the
  // offset on its way to the tool, and every part is the first one.
  it('is cut at the cap, and the model reads what is missing by the offset the answer names', async () => {
    const a = await scriptedApp();
    const text = 'We shop on Saturdays. '.repeat(2_000);
    const id = crypto.randomUUID();
    await a.client.resources.transaction({ [id]: { op: 'create', typeName: '_AgentsFile', nodeId: AGENTS_FILES_NODE_ID, value: { path: 'AGENTS.md', text } } });
    await a.probe((g) => g.takeSeenMessagesForTest());
    const calls = await a.turn([query('_AgentsFile', AGENTS_FILES_NODE_ID), ...[undefined, 20_000, 40_000].map((offset) => read(id, offset))]);
    const told = await toolMessages(a);
    const [page, ...parts] = calls.map((call) => resultOf<{ clipped: true; text: string; note: string }>(call));
    expect(page!.note).toMatch(/^The value was \d+ characters as text and only the first 20000 are here\. Read one with read_resource/);
    expect(parts[0]!.note).toMatch(/^These are characters 0 to 20000 of \d+ as text\. Read on with offset 20000\.$/);
    for (const [i, { clipped, text: kept, note }] of [page!, ...parts].entries()) {
      expect(clipped).toBe(true);
      expect(kept.length).toBeLessThanOrEqual(RESULT_MAX_CHARS);
      expect(told[i]).toContain(note);
      expect(told[i]).not.toContain(text);
    }
    expect((JSON.parse(parts.map((part) => part.text).join('')) as { value: { text: string } }).value.text).toBe(text);
    a.dispose();
  });

  // MUTATION: let the plane fill its own page of 2 MB, and the first answer holds all sixty. Drop
  // the cursor on its way there, and the second answer is the first again.
  it('is a page of a long query, and the model reads on with the cursor it answers', async () => {
    const a = await scriptedApp();
    const ids = Array.from({ length: 60 }, () => crypto.randomUUID());
    await a.client.resources.transaction(Object.fromEntries(ids.map((id, i) =>
      [id, { op: 'create' as const, typeName: '_AgentsFile', nodeId: AGENTS_FILES_NODE_ID, value: { path: `skills/s${i}.md`, text: `Skill ${i}` } }])));
    const pageAt = async (cursor?: string) => resultOf<{ more?: string; cursor?: string; resources: Array<{ id: string }> }>(
      (await a.turn([query('_AgentsFile', AGENTS_FILES_NODE_ID, cursor ? { cursor } : {})]))[0]);
    const first = await pageAt();
    expect(first.resources).toHaveLength(50);
    const rest = await pageAt(first.cursor!);
    expect(rest.cursor).toBeUndefined();
    expect([...first.resources, ...rest.resources].map((r) => r.id).sort()).toEqual([...ids].sort());
    a.dispose();
  });
});
