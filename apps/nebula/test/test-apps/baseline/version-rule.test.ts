/**
 * One version rule for every host (the plane's `#gateClientOp` and `#gateServer`), and every op on
 * an empty host takes the same path.
 *
 * Each host keeps only where its ontology comes from. The Star asks its Galaxy and is answered by
 * fire-back, so an op on an empty Star is told `checking`; the Galaxy's source is the platform
 * seed, which answers at once. The rule is the plane's: ask the source only on a mismatch, and only
 * once while an answer is outstanding, install a row that differs, and answer the op for what it
 * pinned.
 *
 *   - a Galaxy whose source answers a newer seed drains the old subscribers and closes their
 *     connections, then serves the client that pinned the new version — the Galaxy half, which nothing else exercises until the chat
 *     label is first bumped — and installs a second bump the same way;
 *   - what is installed survives a re-initialized DO, host × {upgrade, revert} — the rule's old
 *     failure was cold ("after eviction every operation threw index/row drift");
 *   - the source is asked only on a mismatch;
 *   - a call with no version runs on the platform's types only, and is refused for an app's type;
 *   - one ask per version change: every answer ends the ask, and an unanswered one expires;
 *   - each op's FIRST answer on an empty Star is `checking`, and on an empty Galaxy it is not;
 *   - the client's retries land each kind of subscribe, and when they run out it ends at the stale
 *     signal and reloads nothing, since the Star names no version.
 *
 * In-lane rather than `/live`: the source-ask count is a DO-internal marker, the first answer of a
 * raw op is hidden by the client's own retry, and a re-initialized DO is a state no client can make.
 * `star-serves-current-ontology` and `node-invite-roundtrip` witness the Star's pull live.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { scaffoldVersionWith } from '../fake-build';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { ROOT_NODE_ID, storedFormOf, storedHashOf } from '@lumenize/resources';
import { MESSAGES_NODE_ID, CHAT_MESSAGE_ONTOLOGY_VERSION, CHAT_MESSAGE_TYPES, DEFAULT_CHAT_ID } from '@lumenize/nebula';
import type { Galaxy, Star } from '@lumenize/nebula';
import type { QueryDescriptor, SyncPage, TransactionResult } from '@lumenize/resources';
import { adminClientAt, universeAdminClient, addressOfClient } from '../../test-helpers';
import { NebulaClientTest } from './index';
import type { GalaxyTest, StarTest } from './index';
import { HOST_CLOSE, watching } from './reaper-support';

const uuid = () => crypto.randomUUID();
const TYPES_V1 = 'interface TestResource { title: string }\ninterface Parent { name: string }\ninterface Child {\n/** @index */\nparent: Parent; label: string }';
const TYPES_V2 = 'interface TestResource { title: string; note?: string }\ninterface Parent { name: string }\ninterface Child {\n/** @index */\nparent: Parent; label: string }';
const CHAT_V2 = { version: 'chat-v2', types: `${CHAT_MESSAGE_TYPES}\ninterface Extra { note: string }` };
const CHAT_QUERY: QueryDescriptor = { typeName: 'Message', nodeId: MESSAGES_NODE_ID, filter: { 'value.chat': DEFAULT_CHAT_ID } };
/** The Galaxy's install and the faked build's compile run in place (typia); a hang still reds. */
const COMPILE_TIMEOUT_MS = 60_000;

type SinkEntry = { namespace: string; level: string; message: string; data?: Record<string, any> };
let sink: SinkEntry[] = [];
beforeEach(() => { sink = []; setDebugSink((e) => sink.push(e as unknown as SinkEntry)); });
afterEach(() => clearDebugSink());

/** The source asks the plane made on `instanceName`, counted from the marker it stamps. */
const asks = (instanceName: string) =>
  sink.filter((e) => e.namespace === 'nebula.Resources.source' && e.message === 'ask' && e.data?.instanceName === instanceName).length;

/** The error a raw call answered with, or `null` when it resolved without one. */
async function answer(p: Promise<unknown>): Promise<Error | null> {
  try { const v = await p; return v instanceof Error ? v : null; } catch (e) { return e as Error; }
}

const door = (c: NebulaClientTest) => (c.ctn() as any).resources;

async function starAdmin(star: string, ontologyVersion = 'v1', extra?: Record<string, unknown>) {
  return (await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com', ontologyVersion, extra)).client;
}
async function install(admin: NebulaClientTest, star: string, version: string, types: string) {
  admin.callStarInstallOntology(star, { version, types });
  await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
  expect(admin.lastError).toBeUndefined();
}
async function galaxyOwner(scope: string, ontologyVersion = CHAT_MESSAGE_ONTOLOGY_VERSION) {
  return (await universeAdminClient(
    NebulaClientTest, new Browser(), scope, scope, 'admin@example.com', ontologyVersion,
  )).client;
}
const newGalaxy = () => `vr-${uuid().slice(0, 8)}.app`;
const newStar = () => `vr-${uuid().slice(0, 8)}.app.tenant-a`;

describe('a Galaxy serves a newer seed its source answers', () => {
  it('drains the old version\'s subscribers, then serves the client that pinned the new one', async () => {
    const scope = newGalaxy();
    const owner = await galaxyOwner(scope);
    // A subscriber on the platform seed's version holds a query row.
    const browser = new Browser();
    const watched = watching(browser, scope);
    const onShouldRefreshUI = vi.fn();
    const { client: old } = await universeAdminClient(
      NebulaClientTest, browser, scope, scope, 'admin@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION, { ...watched.config, onShouldRefreshUI },
    );
    const sub = old.resources.subscribeCurrent(CHAT_QUERY);
    await sub.ready;
    await owner.lmz.callAsync('GALAXY', scope, owner.ctn<GalaxyTest>().setChatSourceForTest(CHAT_V2), { timeoutMs: COMPILE_TIMEOUT_MS });

    // The client pinned to the new version posts; its op finds the mismatch, the source answers the
    // newer row, the plane installs it and serves this op.
    const posted = await owner.lmz.callAsync('GALAXY', scope, door(owner).transaction('chat-v2', {
      [uuid()]: { op: 'create', typeName: 'Message', nodeId: MESSAGES_NODE_ID, value: { chat: DEFAULT_CHAT_ID, content: 'on v2' } },
    }), { timeoutMs: COMPILE_TIMEOUT_MS }) as TransactionResult;
    expect(posted.ok).toBe(true);
    expect(await owner.lmz.callAsync('GALAXY', scope, owner.ctn<GalaxyTest>().installedChatVersionForTest())).toBe('chat-v2');

    // The drain came first: the old subscriber's connection closed, and the restore on its next
    // one was refused stale, naming the new version, so the page was asked to reload once.
    // Mutation: skip the close in the install, and the socket stays open.
    await vi.waitFor(() => expect(watched.closes).toEqual([HOST_CLOSE]));
    await vi.waitFor(() => expect(onShouldRefreshUI).toHaveBeenCalledWith(
      expect.objectContaining({ clientVersion: CHAT_MESSAGE_ONTOLOGY_VERSION, currentVersion: 'chat-v2' })), { timeout: 10_000 });
    // The old subscriber's query row went with the drain.
    const oldRows = await (runInDurableObject as any)((env as any).GALAXY.getByName(scope), (_i: any, c: any) =>
      c.storage.sql.exec(`SELECT COUNT(*) AS n FROM Subscriptions WHERE kind = 'query' AND clientAddress = ?`, addressOfClient(old))
        .toArray()[0].n);
    expect(oldRows).toBe(0);
    owner[Symbol.dispose](); old[Symbol.dispose]();
  });

  // A source that answers at once leaves no ask outstanding, so a second bump is asked about and
  // installed like the first. Mutation: remember every ask, not only one answered later.
  it('installs a second newer seed too', async () => {
    const scope = newGalaxy();
    const owner = await galaxyOwner(scope);
    for (const next of [CHAT_V2, { version: 'chat-v3', types: `${CHAT_V2.types}\ninterface More { n: number }` }]) {
      await owner.lmz.callAsync('GALAXY', scope, owner.ctn<GalaxyTest>().setChatSourceForTest(next), { timeoutMs: COMPILE_TIMEOUT_MS });
      const posted = await owner.lmz.callAsync('GALAXY', scope, door(owner).transaction(next.version, {
        [uuid()]: { op: 'create', typeName: 'Message', nodeId: MESSAGES_NODE_ID, value: { chat: DEFAULT_CHAT_ID, content: `on ${next.version}` } },
      }), { timeoutMs: COMPILE_TIMEOUT_MS }) as TransactionResult;
      expect(posted.ok).toBe(true);
      expect(await owner.lmz.callAsync('GALAXY', scope, owner.ctn<GalaxyTest>().installedChatVersionForTest())).toBe(next.version);
    }
    owner[Symbol.dispose]();
  });
});

describe('what is installed survives a re-initialized DO', () => {
  // The rule's old failure split on warm versus cold: a plane that caches what it installed without
  // recording it passes every warm check. Each case installs warm, asserts the pinned client's
  // answer, re-initializes the DO, and asserts the same version is served.
  const cases = [
    {
      host: 'Star', move: 'upgrade', expect: 'v2',
      async run() {
        const star = newStar();
        const admin = await starAdmin(star);
        await install(admin, star, 'v1', TYPES_V1);
        await install(admin, star, 'v2', TYPES_V2);
        return { client: admin, binding: 'STAR' as const, scope: star, reInit: () => admin.lmz.callAsync('STAR', star, admin.ctn<StarTest>().reInitForTest()) };
      },
    },
    {
      host: 'Star', move: 'revert', expect: 'v1',
      async run() {
        const star = newStar();
        const admin = await starAdmin(star);
        await install(admin, star, 'v1', TYPES_V1);
        await install(admin, star, 'v2', TYPES_V2);
        await install(admin, star, 'v1', TYPES_V1);
        return { client: admin, binding: 'STAR' as const, scope: star, reInit: () => admin.lmz.callAsync('STAR', star, admin.ctn<StarTest>().reInitForTest()) };
      },
    },
    {
      host: 'Galaxy', move: 'upgrade', expect: 'chat-v2',
      async run() {
        const scope = newGalaxy();
        const owner = await galaxyOwner(scope);
        // Install the platform seed first, so the next install REPLACES it — without this the only
        // install is a first install, which a plane that forgets replacements would still record.
        await answer(owner.lmz.callAsync('GALAXY', scope, door(owner).read(CHAT_MESSAGE_ONTOLOGY_VERSION, uuid())));
        await owner.lmz.callAsync('GALAXY', scope, owner.ctn<GalaxyTest>().setChatSourceForTest(CHAT_V2), { timeoutMs: COMPILE_TIMEOUT_MS });
        await answer(owner.lmz.callAsync('GALAXY', scope, door(owner).read('chat-v2', uuid()), { timeoutMs: COMPILE_TIMEOUT_MS }));
        return { client: owner, binding: 'GALAXY' as const, scope, reInit: () => owner.lmz.callAsync('GALAXY', scope, owner.ctn<GalaxyTest>().reInitForTest()) };
      },
    },
    {
      host: 'Galaxy', move: 'revert', expect: CHAT_MESSAGE_ONTOLOGY_VERSION,
      async run() {
        const scope = newGalaxy();
        const owner = await galaxyOwner(scope);
        await owner.lmz.callAsync('GALAXY', scope, owner.ctn<GalaxyTest>().setChatSourceForTest(CHAT_V2), { timeoutMs: COMPILE_TIMEOUT_MS });
        await answer(owner.lmz.callAsync('GALAXY', scope, door(owner).read('chat-v2', uuid()), { timeoutMs: COMPILE_TIMEOUT_MS }));
        await owner.lmz.callAsync('GALAXY', scope, owner.ctn<GalaxyTest>().setChatSourceForTest());
        await answer(owner.lmz.callAsync('GALAXY', scope, door(owner).read(CHAT_MESSAGE_ONTOLOGY_VERSION, uuid())));
        return { client: owner, binding: 'GALAXY' as const, scope, reInit: () => owner.lmz.callAsync('GALAXY', scope, owner.ctn<GalaxyTest>().reInitForTest()) };
      },
    },
  ];

  it.each(cases)('$host $move: the version served warm is the version served after re-init', async (c) => {
    const { client, binding, scope, reInit } = await c.run();
    const served = () => answer(client.lmz.callAsync(binding, scope, door(client).read(c.expect, uuid())));
    expect(await served()).toBeNull(); // warm
    sink = [];
    await reInit();
    expect(await served()).toBeNull(); // cold: served from what was recorded, with no source ask
    expect(asks(scope)).toBe(0);
    client[Symbol.dispose]();
  });
});

describe('the source is asked only on a mismatch', () => {
  it('a pinned op matching the installed version asks zero times; a mismatched one asks exactly once', async () => {
    const star = newStar();
    const admin = await starAdmin(star);
    await install(admin, star, 'v1', TYPES_V1);
    sink = [];
    await answer(admin.lmz.callAsync('STAR', star, door(admin).read('v1', uuid())));
    expect(asks(star)).toBe(0);
    await answer(admin.lmz.callAsync('STAR', star, door(admin).read('v-other', uuid())));
    expect(asks(star)).toBe(1);
    // A query pinned to the installed version proceeds: no ask either.
    await admin.lmz.callAsync('STAR', star, door(admin).queryCurrent('v1', { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': uuid() } }));
    expect(asks(star)).toBe(1);
    admin[Symbol.dispose]();
  });
});

/**
 * The client door's gate, as a table of member by version by type, on a Galaxy, which holds a
 * `Message` and a tree. A call that carries no version runs only when everything it names is a
 * platform type; one that names an app's type is refused with `InvalidArgumentError`. A version is
 * typed as required, but mesh arguments are not checked on the wire, and a page reaching another
 * mesh node's tree sends none.
 *
 * Mutations, each caught by the row named for it: let a versionless call through whatever it names
 * (every "refused" row); judge a batch's resource by no type, and not by the stored one (the
 * batch naming a `Message`'s id); skip `#refusePlatformTypes` when the gate judged every op a
 * platform type (the root's `update`); leave the tree gate ungated (the stale `ensureNode`); gate
 * `unsubscribeCurrentSubscribers` (the row that must go).
 */
describe('a call with no version reaches the platform\'s types only', () => {
  const NONE = undefined;
  const ORG_QUERY: QueryDescriptor = { typeName: '_OrgNode', nodeId: ROOT_NODE_ID, filter: {} };
  const rows = (scope: string, where = '1 = 1') => (runInDurableObject as any)((env as any).GALAXY.getByName(scope), (_i: any, c: any) =>
    c.storage.sql.exec(`SELECT COUNT(*) AS n FROM Subscriptions WHERE ${where}`).toArray()[0].n) as Promise<number>;
  const rootRow = (scope: string) => (runInDurableObject as any)((env as any).GALAXY.getByName(scope), (_i: any, c: any) =>
    JSON.stringify(c.storage.sql.exec(`SELECT validFrom, validTo FROM Snapshots WHERE resourceId = ? ORDER BY validFrom`, ROOT_NODE_ID).toArray())) as Promise<string>;
  /**
   * One Galaxy for the whole table, whose owner has posted one `Message`, and that Message's id.
   * Shared because a file that claims many apps under one owner fails its later claims, so every
   * row count below names the topic it is about.
   */
  let shared: ReturnType<typeof makeGalaxyWithMessage> | undefined;
  const galaxyWithMessage = () => (shared ??= makeGalaxyWithMessage());
  async function makeGalaxyWithMessage() {
    const scope = newGalaxy();
    const owner = await galaxyOwner(scope);
    const messageId = uuid();
    const txn = await owner.lmz.callAsync('GALAXY', scope, door(owner).transaction(CHAT_MESSAGE_ONTOLOGY_VERSION, {
      [messageId]: { op: 'create', typeName: 'Message', nodeId: MESSAGES_NODE_ID, value: { chat: DEFAULT_CHAT_ID, content: 'first' } },
    })) as TransactionResult;
    expect(txn.ok).toBe(true);
    const call = (remote: unknown) => owner.lmz.callAsync('GALAXY', scope, remote as never);
    return { scope, owner, messageId, call };
  }
  const refusedNoVersion = (e: Error | null) => {
    expect(e?.name).toBe('InvalidArgumentError');
    expect(e?.message).toContain('carries no ontology version');
  };

  // One row per member that names a type: the app's type is refused, the platform's answers.
  // A list of the deleted is empty: no node of this tree was deleted.
  const BY_NAMED_TYPE = [
    { member: 'queryCurrent', holdsRoot: true },
    { member: 'queryLatest', holdsRoot: true },
    { member: 'queryDeleted', holdsRoot: false },
    { member: 'querySnapshots', holdsRoot: true },
  ].map(({ member, holdsRoot }) => ({
    member, holdsRoot,
    app: (d: any) => d[member](NONE, CHAT_QUERY),
    platform: (d: any) => d[member](NONE, ORG_QUERY),
  }));
  const messageRows = (scope: string) => rows(scope, `typeName = 'Message' OR kind = 'resource'`);
  it.each(BY_NAMED_TYPE)('$member: an app type is refused and leaves no row; a platform type answers', async ({ app, platform, holdsRoot }) => {
    const { scope, owner, call } = await galaxyWithMessage();
    const before = await messageRows(scope);
    refusedNoVersion(await answer(call(app(door(owner)))));
    expect(await messageRows(scope)).toBe(before);
    const page = await call(platform(door(owner))) as { snapshots: Array<{ resourceId: string }> };
    expect(page.snapshots.map((s) => s.resourceId)).toEqual(holdsRoot ? expect.arrayContaining([ROOT_NODE_ID]) : []);
  });

  // A batch names each query in its stored form, so one row per kind of subscription.
  it.each([
    { kind: 'current', holdsRoot: true },
    { kind: 'latest', holdsRoot: true },
    { kind: 'deleted', holdsRoot: false },
  ] as const)('a batch\'s $kind query: an app type is refused in its own entry and leaves no row; a platform type answers', async ({ kind, holdsRoot }) => {
    const { scope, owner, call } = await galaxyWithMessage();
    const batch = (query: QueryDescriptor) => call(door(owner).sync(NONE, { subscriptions: [{ query: storedFormOf(kind, query) }] })) as Promise<SyncPage>;
    const before = await messageRows(scope);
    const refused = await batch(CHAT_QUERY);
    refusedNoVersion((refused.queries[storedHashOf(kind, CHAT_QUERY)] as { refused?: Error } | undefined)?.refused ?? null);
    expect(await messageRows(scope)).toBe(before);
    const answered = (await batch(ORG_QUERY)).queries[storedHashOf(kind, ORG_QUERY)] as { snapshots?: Array<{ resourceId: string }> };
    expect((answered.snapshots ?? []).map((x) => x.resourceId)).toEqual(holdsRoot ? expect.arrayContaining([ROOT_NODE_ID]) : []);
  });

  it('a read and a batch\'s resource are judged by the stored type', async () => {
    const { scope, owner, messageId, call } = await galaxyWithMessage();
    const before = await rows(scope, `topic = '${messageId}'`);
    refusedNoVersion(await answer(call(door(owner).read(NONE, messageId))));
    // A batch names no type, so a `Message`'s id is refused in its own entry, and holds no row.
    const refused = await call(door(owner).sync(NONE, { subscriptions: [{ resourceId: messageId }] })) as SyncPage;
    refusedNoVersion((refused.resources[messageId] as { refused?: Error } | undefined)?.refused ?? null);
    expect(await rows(scope, `topic = '${messageId}'`)).toBe(before);
    // A node's id is stored under the platform's type, so both answer.
    expect((await call(door(owner).read(NONE, ROOT_NODE_ID)) as any)?.value?.slug).toBe('root');
    const answered = await call(door(owner).sync(NONE, { subscriptions: [{ resourceId: ROOT_NODE_ID }] })) as SyncPage;
    expect(answered.resources[ROOT_NODE_ID]).toMatchObject({ snapshot: { value: { slug: 'root' } } });
    // An id nothing is stored under answers as it does with a version.
    const absent = uuid();
    expect(await call(door(owner).read(NONE, absent))).toEqual(await call(door(owner).read(CHAT_MESSAGE_ONTOLOGY_VERSION, absent)));
  });

  it('the roster of an app type\'s query is refused by push and leaves no row; a platform type\'s is kept', async () => {
    const { scope, owner, call } = await galaxyWithMessage();
    await call(door(owner).subscribeCurrentSubscribers(NONE, CHAT_QUERY));
    await vi.waitFor(() => {
      expect(owner.lastQuerySubscribersUpdate?.queryHash).toBe(storedHashOf('current', CHAT_QUERY));
      expect(owner.lastQuerySubscribersUpdate?.error?.name).toBe('InvalidArgumentError');
    });
    expect(await rows(scope, `kind = 'roster' AND topic = '${storedHashOf('current', CHAT_QUERY)}'`)).toBe(0);
    await call(door(owner).subscribeCurrentSubscribers(NONE, ORG_QUERY));
    await vi.waitFor(async () => expect(await rows(scope, `kind = 'roster' AND topic = '${storedHashOf('current', ORG_QUERY)}'`)).toBe(1));
  });

  it('a write: an app type is refused for its missing version, a platform type by the platform-type check', async () => {
    const { scope, owner, messageId, call } = await galaxyWithMessage();
    const root = await rootRow(scope);
    const create = (typeName: string, nodeId: string) => ({ op: 'create', typeName, nodeId, value: { chat: DEFAULT_CHAT_ID, content: 'x' } });
    refusedNoVersion(await answer(call(door(owner).transaction(NONE, { [uuid()]: create('Message', MESSAGES_NODE_ID) }))));
    // The gate lets these through, since each names only a platform type, and the second check
    // refuses them, with a version or without.
    const platformOps: Array<Record<string, unknown>> = [
      { [ROOT_NODE_ID]: { op: 'update', value: { slug: 'root', label: 'Mine', parents: [], grants: {} } } },
      { [ROOT_NODE_ID]: { op: 'delete' } },
      { [uuid()]: create('_OrgNode', ROOT_NODE_ID) },
    ];
    for (const ops of platformOps) {
      for (const version of [NONE, CHAT_MESSAGE_ONTOLOGY_VERSION]) {
        const e = await answer(call(door(owner).transaction(version, ops)));
        expect(e?.name).toBe('InvalidArgumentError');
        expect(e?.message).toContain('is a platform type, which only the platform writes');
      }
    }
    // One op of each kind: the app's op refuses the whole call, so nothing is written.
    const second = uuid();
    refusedNoVersion(await answer(call(door(owner).transaction(NONE, {
      [uuid()]: create('_OrgNode', ROOT_NODE_ID), [second]: create('Message', MESSAGES_NODE_ID),
    }))));
    expect(await call(door(owner).read(CHAT_MESSAGE_ONTOLOGY_VERSION, second))).toBeNull();
    expect(await rootRow(scope)).toBe(root);
  });

  it('a batch is judged subscription by subscription', async () => {
    const { scope, owner, call } = await galaxyWithMessage();
    const page = await call(door(owner).sync(NONE, { subscriptions: [{ query: storedFormOf('current', ORG_QUERY) }, { query: storedFormOf('current', CHAT_QUERY) }] })) as
      { queries: Record<string, { refused?: Error }> };
    expect(page.queries[storedHashOf('current', ORG_QUERY)]).toBeDefined();
    expect(page.queries[storedHashOf('current', ORG_QUERY)].refused).toBeUndefined();
    refusedNoVersion(page.queries[storedHashOf('current', CHAT_QUERY)].refused ?? null);
    expect(await rows(scope, `topic = '${storedHashOf('current', CHAT_QUERY)}'`)).toBe(0);
  });

  it('an invite runs with the host\'s version and with none', async () => {
    const { owner, call } = await galaxyWithMessage();
    for (const version of [CHAT_MESSAGE_ONTOLOGY_VERSION, NONE]) {
      const ack = await call(door(owner).invite(version, [{ email: `vr-${uuid().slice(0, 8)}@example.com`, grants: [{ nodeId: ROOT_NODE_ID, permission: 'read' }] }])) as { accepted: number };
      expect(ack.accepted).toBe(1);
    }
  });

  it('the tree gate: a version that differs is stale, the host\'s version and none both write', async () => {
    const { owner, call } = await galaxyWithMessage();
    const ensure = (version: string | undefined, id: string) =>
      call(door(owner).orgTree(version).ensureNode(id, ROOT_NODE_ID, `n-${id.slice(0, 8)}`, 'A node'));
    const stale = uuid();
    const e = await answer(ensure('v-other', stale));
    expect(e?.name).toBe('OntologyStaleError');
    expect(await call(door(owner).read(NONE, stale))).toBeNull();
    for (const version of [CHAT_MESSAGE_ONTOLOGY_VERSION, NONE]) {
      const id = uuid();
      await ensure(version, id);
      expect((await call(door(owner).read(NONE, id)) as any)?.value?.label).toBe('A node');
    }
  });

  /**
   * Every key the door hands the wire, each either gated or carrying the reason it is not. A
   * gated member answers a version that differs with the stale error, in the channel that member
   * reports through, and answers a call with no version that names an app's type with
   * `InvalidArgumentError`. A member added to the door fails the key comparison until it has a row.
   */
  const WALK_QUERY: QueryDescriptor = { typeName: 'Message', nodeId: MESSAGES_NODE_ID, filter: { 'value.chat': 'walk' } };
  type Walked = { owner: NebulaClientTest; messageId: string; call: (remote: unknown) => Promise<unknown> };
  /** A roster's refusal arrives by push, keyed by the query's hash. */
  const rosterError = async ({ owner, call }: Walked, version: string | undefined, query: QueryDescriptor) => {
    await call(door(owner).subscribeCurrentSubscribers(version, query));
    await vi.waitFor(() => expect(owner.lastQuerySubscribersUpdate?.queryHash).toBe(storedHashOf('current', query)));
    return (owner.lastQuerySubscribersUpdate?.error as Error | undefined) ?? null;
  };
  const GATED: Record<string, { withVersion: (w: Walked, v: string | undefined) => Promise<Error | null>; namesAppType: boolean }> = {
    transaction: { namesAppType: true, withVersion: ({ owner, call }, v) => answer(call(door(owner).transaction(v, {
      [uuid()]: { op: 'create', typeName: 'Message', nodeId: MESSAGES_NODE_ID, value: { chat: DEFAULT_CHAT_ID, content: 'walk' } } }))) },
    read: { namesAppType: true, withVersion: ({ owner, call, messageId }, v) => answer(call(door(owner).read(v, messageId))) },
    queryCurrent: { namesAppType: true, withVersion: ({ owner, call }, v) => answer(call(door(owner).queryCurrent(v, WALK_QUERY))) },
    queryLatest: { namesAppType: true, withVersion: ({ owner, call }, v) => answer(call(door(owner).queryLatest(v, WALK_QUERY))) },
    queryDeleted: { namesAppType: true, withVersion: ({ owner, call }, v) => answer(call(door(owner).queryDeleted(v, WALK_QUERY))) },
    querySnapshots: { namesAppType: true, withVersion: ({ owner, call }, v) => answer(call(door(owner).querySnapshots(v, WALK_QUERY))) },
    subscribeCurrentSubscribers: { namesAppType: true, withVersion: (w, v) => rosterError(w, v, { ...WALK_QUERY, filter: { 'value.chat': `walk-${v ?? 'none'}` } }) },
    // With no version a batch refuses subscription by subscription, inside the page it answers.
    sync: { namesAppType: true, withVersion: async ({ owner, call }, v) => {
      try {
        const page = await call(door(owner).sync(v, { subscriptions: [{ query: storedFormOf('current', WALK_QUERY) }] })) as SyncPage;
        return (page.queries[storedHashOf('current', WALK_QUERY)] as { refused?: Error } | undefined)?.refused ?? null;
      } catch (e) { return e as Error; }
    } },
    // These name only platform types, so with no version they run: the tree gate's test and the
    // invite's hold that half.
    invite: { namesAppType: false, withVersion: ({ owner, call }, v) => answer(call(door(owner).invite(v, []))) },
    orgTree: { namesAppType: false, withVersion: ({ owner, call }, v) => answer(call(door(owner).orgTree(v).getState())) },
    // A read names the resource whose file it asks for, so the gate judges that resource's type.
    files: { namesAppType: true, withVersion: ({ owner, call, messageId }, v) => answer(call(door(owner).files.tickets(v, { reads: [{ resourceId: messageId, validFrom: '2026-01-01T00:00:00.000Z', fileId: crypto.randomUUID() }] }))) },
  };
  const UNGATED: Record<string, string> = {
    unsubscribeCurrentSubscribers: 'a stale page must still be able to drop its row',
    resetDevData: 'checks dominion over its host itself, and names no type',
    installOntologyVersion: 'admits only the installer, and is what changes the version',
  };
  it('every member of the door is gated, or says why not', async () => {
    const w = await galaxyWithMessage();
    const keys = await (runInDurableObject as any)((env as any).GALAXY.getByName(w.scope), (inst: any) => Object.keys(inst.resources)) as string[];
    expect(keys.sort()).toEqual([...Object.keys(GATED), ...Object.keys(UNGATED)].sort());
    for (const [member, row] of Object.entries(GATED)) {
      const stale = await row.withVersion(w, 'v-other');
      expect(stale?.name, `${member} with a version that differs`).toBe('OntologyStaleError');
      if (row.namesAppType) {
        const refused = await row.withVersion(w, undefined);
        expect(refused?.name, `${member} with no version`).toBe('InvalidArgumentError');
        expect(refused?.message, `${member} with no version`).toContain('carries no ontology version');
      }
    }
  });

  it('a roster\'s unsubscribe carries no version and drops the row', async () => {
    const { scope, owner, call } = await galaxyWithMessage();
    const hash = storedHashOf('current', CHAT_QUERY);
    await call(door(owner).subscribeCurrentSubscribers(CHAT_MESSAGE_ONTOLOGY_VERSION, CHAT_QUERY));
    await vi.waitFor(async () => expect(await rows(scope, `kind = 'roster' AND topic = '${hash}'`)).toBe(1));
    await call(door(owner).unsubscribeCurrentSubscribers(hash));
    expect(await rows(scope, `kind = 'roster' AND topic = '${hash}'`)).toBe(0);
  });
});

describe('the Star asks its Galaxy once per version change', () => {
  // In the vitest-plugin lane because only here can an answer be held until every op has arrived:
  // live, the Galaxy answers in tens of milliseconds and the count would depend on timing.
  const holdAnswers = (c: NebulaClientTest, star: string, hold: boolean) =>
    c.lmz.callAsync('STAR', star, c.ctn<StarTest>().holdOntologyAnswersForTest(hold));
  const galaxyAsks = (star: string) => sink.filter((e) =>
    e.namespace === 'nebula.Galaxy.ontology' && e.message === 'current asked' && e.data?.caller === star).length;

  // Mutation: let `#settle` ask on every mismatch, as it did before the memory.
  it('ten mismatched ops while an answer is outstanding make one ask of the Galaxy', async () => {
    const galaxy = newGalaxy();
    const owner = await galaxyOwner(galaxy);
    const v1 = await build(owner, galaxy, TYPES_V1);
    const dev = `${galaxy}.dev`;
    const client = (await universeAdminClient(NebulaClientTest, new Browser(), galaxy, dev, 'admin@example.com', v1)).client;
    try {
      await holdAnswers(client, dev, true);
      sink = [];
      for (let i = 0; i < 10; i++) {
        const e = await answer(client.lmz.callAsync('STAR', dev, door(client).read(v1, uuid())));
        expect((e as any)?.checking).toBe(true);
      }
      expect(galaxyAsks(dev)).toBe(1);
      expect(asks(dev)).toBe(1);
      // Released, the one answer installs, and the next op runs.
      await holdAnswers(client, dev, false);
      expect(await answer(client.lmz.callAsync('STAR', dev, door(client).read(v1, uuid())))).toBeNull();
    } finally { owner[Symbol.dispose](); client[Symbol.dispose](); }
  }, 60_000);

  // Mutation: clear the memory only when a row installs.
  it('an answer of none ends the ask, so the next mismatched op asks again', async () => {
    const star = newStar();
    const admin = await starAdmin(star);
    sink = [];
    await answer(admin.lmz.callAsync('STAR', star, door(admin).read('v1', uuid())));
    expect(asks(star)).toBe(1);
    await vi.waitFor(() => expect(sink.some((e) => e.message === 'ontology pull returned no row' && e.data?.instanceName === star)).toBe(true));
    await answer(admin.lmz.callAsync('STAR', star, door(admin).read('v1', uuid())));
    expect(asks(star)).toBe(2);
    admin[Symbol.dispose]();
  });

  // Mutation: clear the memory only for a row or none, never for an Error.
  it('an Error answer ends the ask too', async () => {
    const star = newStar();
    const admin = await starAdmin(star);
    await holdAnswers(admin, star, true);
    sink = [];
    await answer(admin.lmz.callAsync('STAR', star, door(admin).read('v1', uuid())));
    await answer(admin.lmz.callAsync('STAR', star, door(admin).read('v1', uuid())));
    expect(asks(star)).toBe(1); // the second op waited on the first ask
    await admin.lmz.callAsync('STAR', star, admin.ctn<StarTest>().deliverOntologyAnswerForTest('error'));
    await answer(admin.lmz.callAsync('STAR', star, door(admin).read('v1', uuid())));
    expect(asks(star)).toBe(2);
    await holdAnswers(admin, star, false);
    admin[Symbol.dispose]();
  });

  // Mutation: drop the age check in `#askPending`.
  it('an ask whose answer never comes is made again once it is too old', async () => {
    const star = newStar();
    const admin = await starAdmin(star);
    await holdAnswers(admin, star, true);
    sink = [];
    await answer(admin.lmz.callAsync('STAR', star, door(admin).read('v1', uuid())));
    await answer(admin.lmz.callAsync('STAR', star, door(admin).read('v1', uuid())));
    expect(asks(star)).toBe(1);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.setSystemTime(Date.now() + 11_000);
      await answer(admin.lmz.callAsync('STAR', star, door(admin).read('v1', uuid())));
    } finally { vi.useRealTimers(); }
    expect(asks(star)).toBe(2);
    await holdAnswers(admin, star, false);
    admin[Symbol.dispose]();
  });
});

describe('every op on an empty host takes the same path', () => {
  // The FIRST answer of a raw op, because the client's own retry repairs the end state. The Star's
  // Galaxy answers a tenant Star no row until something is published, so the Star stays empty and
  // every op keeps being told `checking`. How many asks they cost is the describe above's.
  it('each op on an empty Star is first told `checking`', async () => {
    const star = newStar();
    const admin = await starAdmin(star);
    const query: QueryDescriptor = { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': uuid() } };
    const hash = storedHashOf('current', query);

    const txn = await answer(admin.lmz.callAsync('STAR', star, door(admin).transaction('v1', {
      [uuid()]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'x' } },
    })));
    const read = await answer(admin.lmz.callAsync('STAR', star, door(admin).read('v1', uuid())));
    const invite = await answer(admin.lmz.callAsync('STAR', star, door(admin).invite('v1', [{ email: 'x@example.com', grants: [{ nodeId: ROOT_NODE_ID, permission: 'read' }] }])));
    for (const e of [txn, read, invite]) {
      expect(e?.name).toBe('OntologyStaleError');
      expect((e as any).checking).toBe(true);
    }

    const batch = await answer(admin.lmz.callAsync('STAR', star, door(admin).sync('v1', {
      subscriptions: [{ resourceId: uuid() }, { query: storedFormOf('current', query) }],
    })));
    expect(batch?.name).toBe('OntologyStaleError');
    expect((batch as any).checking).toBe(true);
    await admin.lmz.callAsync('STAR', star, door(admin).subscribeCurrentSubscribers('v1', query));
    await vi.waitFor(() => {
      expect(admin.lastQuerySubscribersUpdate?.queryHash).toBe(hash);
      expect((admin.lastQuerySubscribersUpdate?.error as any)?.checking).toBe(true);
    });
    admin[Symbol.dispose]();
  });

  it('no op on an empty Galaxy is told `checking` — its source answers at once', async () => {
    const scope = newGalaxy();
    const owner = await galaxyOwner(scope);
    const txn = await owner.lmz.callAsync('GALAXY', scope, door(owner).transaction(CHAT_MESSAGE_ONTOLOGY_VERSION, {
      [uuid()]: { op: 'create', typeName: 'Message', nodeId: MESSAGES_NODE_ID, value: { chat: DEFAULT_CHAT_ID, content: 'first' } },
    })) as TransactionResult;
    expect(txn.ok).toBe(true);
    // A second fresh Galaxy, so each first answer is taken on an empty host.
    const scope2 = newGalaxy();
    const owner2 = await galaxyOwner(scope2);
    expect(await answer(owner2.lmz.callAsync('GALAXY', scope2, door(owner2).read(CHAT_MESSAGE_ONTOLOGY_VERSION, uuid())))).toBeNull();
    owner[Symbol.dispose](); owner2[Symbol.dispose]();
  });
});

/**
 * A Galaxy whose build landed `types` when given, and its fresh, empty `.dev` Star, whose admin
 * pins that version — so the admin's first subscribe is told `checking` while the Star pulls.
 * The `.dev` Star, because it is the one Star a build's row reaches before anything is published.
 */
async function emptyStarUnderGalaxy(types?: string) {
  const galaxy = newGalaxy();
  const owner = await galaxyOwner(galaxy);
  const version = types ? await build(owner, galaxy, types) : 'never-built';
  const star = `${galaxy}.dev`;
  const onShouldRefreshUI = vi.fn();
  const client = (await universeAdminClient(
    NebulaClientTest, new Browser(), galaxy, star, 'admin@example.com', version, { onShouldRefreshUI },
  )).client;
  return { galaxy, owner, client, star, onShouldRefreshUI };
}

/** Write `types` as the Galaxy's ontology source and build, over the faked job, so the row lands
 *  as the `.dev` Star's current one; returns its version. A landing hands `.dev` its row, and
 *  `.dev` refuses that one install here, so the Star pulls the row when an op pins it, as it does
 *  when a landing's install never arrives. */
async function build(owner: NebulaClientTest, galaxy: string, types: string): Promise<string> {
  await owner.lmz.callAsync('STAR', `${galaxy}.dev`, owner.ctn<StarTest>().refuseInstallForTest());
  await owner.lmz.callAsync('GALAXY', galaxy, owner.ctn<Galaxy>().writeSource('src/ontology/types.d.ts', types));
  await owner.lmz.callAsync('GALAXY', galaxy, owner.ctn<Galaxy>().buildNow({}), { timeoutMs: COMPILE_TIMEOUT_MS });
  return scaffoldVersionWith(types);
}

const CHILD = () => ({ typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': uuid() } });
const EMPTY_STAR_KINDS = [
  { kind: 'query', land: (c: NebulaClientTest) => c.resources.subscribeCurrent(CHILD()).ready },
  { kind: 'roster', land: (c: NebulaClientTest) => c.subscribeCurrentSubscribers(CHILD()).ready },
] as const;

describe('the client retries each kind of subscribe while its host installs', () => {
  it.each(EMPTY_STAR_KINDS)('$kind: lands after `checking` without firing the refresh signal', async ({ land }) => {
    const { owner, client, star, onShouldRefreshUI } = await emptyStarUnderGalaxy(TYPES_V1);
    try {
      sink = [];
      await land(client);
      expect(asks(star)).toBeGreaterThanOrEqual(1); // the first answer WAS `checking`
      expect(onShouldRefreshUI).not.toHaveBeenCalled();
    } finally { owner[Symbol.dispose](); client[Symbol.dispose](); }
  }, 30_000);

  // Mutation: let a refusal naming no version reload (`decideStale`), and the hook is called.
  it.each(EMPTY_STAR_KINDS)('$kind: when the retries run out it ends at the stale signal, and reloads nothing', async ({ land }) => {
    // No build has landed, so every answer stays `checking` and names no version: a reload would
    // serve the same page, so the op ends stale and the hook is never called.
    const { owner, client, onShouldRefreshUI } = await emptyStarUnderGalaxy();
    try {
      await expect(land(client)).rejects.toMatchObject({ name: 'OntologyStaleError', currentVersion: '' });
      expect(onShouldRefreshUI).not.toHaveBeenCalled();
    } finally { owner[Symbol.dispose](); client[Symbol.dispose](); }
  }, 30_000);

  // A resource subscribe needs a resource that exists, so its `checking` arises on an UPGRADE: the
  // Star serves V1 and holds a resource, a build lands V2, and a client pinned to V2 subscribes.
  async function starHoldingAResource() {
    const { galaxy, owner, client: v1Admin, star } = await emptyStarUnderGalaxy(TYPES_V1);
    const rid = uuid();
    const created = await v1Admin.resources.transaction({
      [rid]: { op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'held' } } as any,
    });
    expect(created.kind).toBe('committed');
    return { galaxy, owner, v1Admin, star, rid };
  }

  it('resource: lands after `checking` without firing the refresh signal', async () => {
    const { galaxy, owner, v1Admin, star, rid } = await starHoldingAResource();
    const v2 = await build(owner, galaxy, TYPES_V2);
    const onShouldRefreshUI = vi.fn();
    const client = (await universeAdminClient(
      NebulaClientTest, new Browser(), galaxy, star, 'admin@example.com', v2, { onShouldRefreshUI },
    )).client;
    try {
      sink = [];
      const snap = await client.resources.subscribe('TestResource', rid).snapshot;
      expect(snap?.value).toEqual({ title: 'held' });
      expect(asks(star)).toBeGreaterThanOrEqual(1);
      expect(onShouldRefreshUI).not.toHaveBeenCalled();
    } finally { for (const c of [owner, v1Admin, client]) c[Symbol.dispose](); }
  }, 60_000);

  it('resource: when the retries run out it ends at the stale signal', async () => {
    const { galaxy, owner, v1Admin, star, rid } = await starHoldingAResource();
    const onShouldRefreshUI = vi.fn();
    const client = (await universeAdminClient(
      NebulaClientTest, new Browser(), galaxy, star, 'admin@example.com', 'never-built', { onShouldRefreshUI },
    )).client;
    try {
      await expect(client.resources.subscribe('TestResource', rid).snapshot).rejects.toMatchObject({ name: 'OntologyStaleError' });
      expect(onShouldRefreshUI).toHaveBeenCalled();
    } finally { for (const c of [owner, v1Admin, client]) c[Symbol.dispose](); }
  }, 60_000);
});
