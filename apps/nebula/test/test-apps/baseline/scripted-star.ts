/**
 * An app whose agent runs a scripted model on its `.dev` Star, for a test that needs a model that
 * does what a script says, a call kept open, or a restart on demand. The people, their Clients, the
 * posts, the commit hook and the turns are real.
 */
import { env, runInDurableObject } from 'cloudflare:test';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { clearDebugSink, setDebugSink, type DebugLogOutput } from '@lumenize/debug';
import { Browser } from '@lumenize/testing';
import { APP_CHATS_NODE_ID, postsOf, ROOT_NODE_ID, writtenByAgent } from '@lumenize/resources';
import type { _File, SnapshotMeta } from '@lumenize/resources';
import { contentText, type ChatMessage } from '../../../src/model-reply';
import type { StoredRound } from '../../../src/model-reply';
import type { ChatRecord } from '../../../src/agent-turn';
import { NAMELESS } from '../../../src/profile-names';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '../../../src/chat-constants';
import { writeAgentSettings, writeAgentsFile } from '../../lib/agents-file';
import { createInvitedClient, createSubject, uniqueGalaxyScope, universeAdminClient } from '../../test-helpers';
import { NebulaClientTest } from './index';
import type { ClefStep, ModelStep, StarTest } from './index';

export interface Person { client: NebulaClientTest; sub: string; profileId: string; email: string }
type PostValue = { content: string; answers?: string[]; attachments?: _File[] };
export interface StoredPost { id: string; value: PostValue; meta: SnapshotMeta }
export type AskedModel = Array<{ role: string; content: string }>;

const TYPES = 'interface Item { name: string; bought: boolean; }';
/** Those, and a type that holds a file, for {@link scriptedStar}. */
export const WITH_RECIPES = `${TYPES}\ninterface Recipe { title: string; photo?: _File; }`;

/** The lines each test of a file logs, for its assertions. Call it once, at the top of the file. */
export function watchLogs() {
  let entries: DebugLogOutput[] = [];
  beforeEach(() => { entries = []; setDebugSink((e) => entries.push(e)); });
  afterEach(() => { clearDebugSink(); });
  const logged = (namespace: string, message?: string): DebugLogOutput[] =>
    entries.filter((e) => e.namespace === namespace && (message === undefined || e.message === message));
  const untilLogged = (namespace: string, message: string, count = 1): Promise<void> => vi.waitFor(() => {
    expect(logged(namespace, message).length).toBeGreaterThanOrEqual(count);
  }, { timeout: 15_000, interval: 20 });
  return {
    logged, untilLogged,
    /** Wait until the scripted model has held its call for the `count`th time in the test. */
    untilHeld: (count = 1): Promise<void> => untilLogged('nebula.StarTest.hold', 'held', count),
  };
}

/** One piece of a stream, as a page heard it. */
export interface Piece { stream: string; text: string; at: number; replyTo?: string }
/** The words of these pieces, as a page puts them together. */
export const words = (pieces: Piece[]): string => pieces.map(({ text }) => text).join('');

/** Every piece `person`'s page is sent for the chat, from now on. */
export async function hear(person: Person, chat: string): Promise<Piece[]> {
  const pieces: Piece[] = [];
  const before = new Map<string, number>();
  person.client.onStreamChunk((stream, whole, replyTo) => {
    pieces.push({ stream, text: whole.slice(before.get(stream) ?? 0), at: Date.now(), ...(replyTo ? { replyTo } : {}) });
    before.set(stream, whole.length);
  });
  await person.client.resources.subscribeCurrent(postsOf(chat)).ready;
  return pieces;
}

/** A chat's post, as its line in a message to the model has it. */
export interface PostLine { id?: string; at?: string; from: string; you?: true; sub?: string; text: string; files?: unknown[] }

/** The posts that a message to the model holds, in the order they stand in it. */
export function linesIn({ content }: { content: unknown }): PostLine[] {
  return contentText(content as ChatMessage['content']).split('\n').filter((line) => line.startsWith('{"')).map((line) => JSON.parse(line) as PostLine);
}

/** The posts that a request tells the model to answer, each as its line has it. */
export function toAnswer(messages: ReadonlyArray<{ role: string; content: unknown }>): PostLine[] {
  const asked = messages.filter(({ role }) => role === 'user');
  const lines = asked.flatMap(linesIn);
  return asked.flatMap((message) => [...JSON.stringify(message.content).matchAll(/- the post `([^`]+)`/g)])
    .map(([, id]) => lines.find((line) => line.id === id)!);
}

/** A name as a sentence of ours has it. */
const inLine = (name: string): string => (name === NAMELESS ? name : JSON.stringify(name));
/** What a message says came after the agent's own posts: each of those, then what it says of each person.
 *  That is a sentence, or their name with the id and the words of each post, and a third entry where no
 *  turn answers it. {@link cameBefore} is the sentence for a post that came before the agent's own. */
export const writtenSince = (...told: Array<[own: string, ...people: Array<string | [name: string, ...posts: Array<[id: string, text: string, passedOver?: true]>]>]>): string =>
  `# What has been written since your posts\n\n${told.map(([own, ...people]) => `You posted this:\n\n${JSON.stringify(own)}\n\n${people.map((person) => {
    if (typeof person === 'string') return `- ${person}`;
    const [name, ...posts] = person;
    return `- ${inLine(name)} has written ${posts.length > 0 ? `this since: ${posts.map(quoted).join('; then ')}` : 'nothing since, so has not answered it.'}`;
  }).join('\n')}`).join('\n\n')}`;
/** One post as {@link writtenSince} quotes it. */
export const quoted = ([id, text, passedOver]: [id: string, text: string, passedOver?: true]): string => `${JSON.stringify(text)}, in the post \`${id}\`${passedOver ? ', which was for someone else' : ''}`;
/** What {@link writtenSince} says, ahead of the rest, of a post to answer that came before the agent's own. */
export const cameBefore = (name: string, post: [id: string, text: string]): string => `${inLine(name)} wrote ${quoted(post)}, before you posted that. It is no answer to it, so do not take it for one.`;
/** That part of a message, from its heading to the next one. */
export const partSince = ({ content }: { content: unknown }): string | undefined => (content as string).split(/\n\n(?=# )/).find((part) => part.startsWith('# What has been written since'));

/**
 * Jennifer's app, with Sally and Sam in it. `lists` is an orgTree node both may write, and `sams`
 * one that Sam alone may. Each holds an `Item` when the test creates one.
 */
export async function scriptedStar(types = TYPES) {
  const { galaxy, dev } = uniqueGalaxyScope();
  // An owner of its own for each app, since one may claim only so many.
  const owner = `jennifer-${crypto.randomUUID().slice(0, 8)}@example.com`;
  const { client, accessToken, payload } = await universeAdminClient(NebulaClientTest, new Browser(), galaxy, dev, owner);
  const jennifer: Person = { client, sub: payload.sub, profileId: payload.profileId, email: owner };
  // A fresh stub for each call, since a restart breaks the ones made before it.
  const star = () => env.STAR.getByName(dev) as unknown as DurableObjectStub<StarTest>;
  client.callStarInstallOntology(dev, { version: 'v1', types });
  await vi.waitFor(() => { expect(client.callCompleted).toBe(true); });
  expect(client.lastError).toBeUndefined();

  const join = async (name: string): Promise<Person> => {
    const browser = new Browser();
    const email = `${name.toLowerCase()}-${crypto.randomUUID().slice(0, 8)}@example.com`;
    await createSubject(browser, dev, accessToken, email);
    const { client: theirs, payload: claims } = await createInvitedClient(NebulaClientTest, browser, dev, dev, email);
    return { client: theirs, sub: claims.sub, profileId: claims.profileId, email };
  };
  const sally = await join('Sally');
  const sam = await join('Sam');
  const node = async (slug: string, ...writers: Person[]): Promise<string> => {
    const id = crypto.randomUUID();
    await client.orgTree.ensureNode(id, ROOT_NODE_ID, slug, slug);
    for (const { sub } of writers) await client.orgTree.setPermission(id, sub, 'write');
    return id;
  };

  // Jennifer's Client on the app's Galaxy, where she tells the agent things. Most tests need none.
  let galaxyClient: NebulaClientTest | undefined;
  const studio = async (): Promise<NebulaClientTest> => galaxyClient
    ??= (await universeAdminClient(NebulaClientTest, new Browser(), galaxy, galaxy, owner, CHAT_MESSAGE_ONTOLOGY_VERSION)).client;

  const inside = <T>(fn: (ctx: DurableObjectState) => T): Promise<T> =>
    (runInDurableObject as any)(star(), (_: unknown, ctx: DurableObjectState) => fn(ctx));

  const postsOn = async (chat: string, by: Person = jennifer): Promise<StoredPost[]> =>
    (await by.client.resources.queryCurrent(postsOf(chat))).snapshots
      .map(({ resourceId, value, meta }) => ({ id: resourceId, value: value as StoredPost['value'], meta }));

  const record = (chat: string): Promise<ChatRecord | undefined> => inside((ctx) => ctx.storage.kv.get<ChatRecord>(`chat:${chat}`));

  const post = async (person: Person, chat: string, content: string, more: Omit<PostValue, 'content'> = {}): Promise<string> => {
    const id = crypto.randomUUID();
    await person.client.resources.transaction({
      [id]: { op: 'create', typeName: '_ChatMessage', nodeId: chat, value: { content, ...more } },
    });
    return id;
  };
  const reply = (chat: string, answers: string): Promise<StoredPost> => vi.waitFor(async () => {
    const found = (await postsOn(chat)).find(({ meta, value }) => writtenByAgent(meta) && value.answers?.includes(answers));
    expect(found, `a reply to ${answers}`).toBeDefined();
    return found!;
  }, { timeout: 20_000, interval: 50 });
  const rounds = async (): Promise<Array<StoredRound & { message: string }>> =>
    (await client.resources.queryCurrent({ typeName: '_ChatRound', nodeId: APP_CHATS_NODE_ID, filter: {} })).snapshots
      .map(({ value }) => value as unknown as StoredRound & { message: string })
      .sort((a, b) => a.index - b.index);
  const roundsOf = async (written: string) => (await rounds()).filter(({ message }) => message === written);
  const callsOf = async (written: string): Promise<StoredRound['calls']> => (await roundsOf(written)).flatMap(({ calls }) => calls);

  return {
    galaxy, dev, studio, agent: `agent:${galaxy}`, jennifer, sally, sam, star, inside, postsOn,
    /** Write a file of what the agent is told. */
    tell: async (path: string, text: string): Promise<void> => writeAgentsFile(await studio(), path, text),
    settings: async (value: Parameters<typeof writeAgentSettings>[1]): Promise<void> => writeAgentSettings(await studio(), value),
    lists: await node('lists', sally, sam),
    sams: await node('sams', sam),
    /** What the model does with each of its next requests, one list to a request. */
    script: (...replies: ModelStep[][]): Promise<void> => star().scriptModelForTest(...replies) as unknown as Promise<void>,
    requests: (): Promise<AskedModel[]> => star().modelRequestsForTest() as unknown as Promise<AskedModel[]>,
    /** What Clef 2 does with each of its next questions. With none left, a post is the agent's. */
    clef: (...steps: ClefStep[]): Promise<void> => star().scriptClefForTest(...steps) as unknown as Promise<void>,
    /** Each chat Clef 2 was sent. The last line is the post it was asked about. */
    clefAsked: (): Promise<string[]> => star().clefAskedForTest() as unknown as Promise<string[]>,
    record,
    /** Wait until `post` has been taken in, and the turn that took it in is over with none after it. */
    settled: (chat: string, post: string): Promise<void> => vi.waitFor(async () => {
      const written = (await postsOn(chat)).find(({ id }) => id === post)!.meta.validFrom;
      const { takenThrough, turn } = (await record(chat))!;
      expect([turn, takenThrough!.validFrom >= written]).toEqual([undefined, true]);
    }, { timeout: 15_000 }),
    post,
    /** The agent's post that answers a post, once it is there. */
    reply,
    /** Post as `person`, and answer the reply with the calls of its turn. */
    ask: async (person: Person, chat: string, text: string, more?: Omit<PostValue, 'content'>): Promise<{ said: string; calls: StoredRound['calls'] }> => {
      const { id, value } = await reply(chat, await post(person, chat, text, more));
      return { said: value.content, calls: await callsOf(id) };
    },
    /** Every round of the app's turns, by its index, for a test whose app has run one turn. */
    rounds,
    /** The calls of the turn that wrote a reply, in order. */
    callsOf,
    /** The ids of the posts that each round of that turn was first shown. */
    postsShownIn: async (written: string): Promise<Array<string[] | undefined>> => (await roundsOf(written)).map(({ posts }) => posts?.map(({ id }) => id)),
    /** What the agent has posted in a chat where it answered nobody, oldest first. */
    spokeFirst: async (chat: string): Promise<string[]> => (await postsOn(chat))
      .filter(({ meta, value }) => writtenByAgent(meta) && !value.answers).map(({ value }) => value.content),
    items: async (nodeId: string): Promise<Array<{ id: string; name: string; meta: SnapshotMeta }>> =>
      (await client.resources.queryCurrent({ typeName: 'Item', nodeId, filter: {} })).snapshots
        .map(({ resourceId, value, meta }) => ({ id: resourceId, name: (value as { name: string }).name, meta })),
    /** Bring the Star a version of the app, as each build does in `.dev`. With `holdMs`, each check of
     *  a write against it takes that long. */
    land: (version: string, holdMs?: number): Promise<unknown> => jennifer.client.lmz.callAsync('STAR', dev,
      jennifer.client.ctn<StarTest>().applyOntologyForTest({ version, types: 'interface Item { name: string; bought: boolean; }' }, holdMs), { timeoutMs: 30_000 }),
    /** Restart the Star, as an eviction would, and wake it: storage stays, and nothing else. */
    restart: async (): Promise<void> => {
      await inside((ctx) => { ctx.abort('an eviction, in a test'); }).catch(() => { /* the abort rejects the call that made it */ });
      await vi.waitFor(() => star().toolRunsForTest());
    },
    dispose: (): void => { for (const each of [jennifer.client, sally.client, sam.client, galaxyClient]) each?.[Symbol.dispose](); },
  };
}
