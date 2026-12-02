/**
 * `ClientResources` restores what a Client subscribed to when its host may have lost it: on the
 * reconnect after the host reports a loss, and on the reconnect after a token whose admin verdict
 * changed.
 *
 * vitest-plugin rather than `/live`, for what each limb has to do that no running system lets a
 * scenario do on demand. The first evicts the host node and deletes its subscription rows, standing
 * in for the reapers a failed push would have run, then reads the rows back from the host's storage.
 * The second demotes an admin, which no product path does yet, and lets the token lapse on a clock
 * the Worker and every Durable Object follow (`vi.setSystemTime`). `resubscribe-when-lost` drives the
 * losses a scenario can cause, through Nebula's pages.
 *
 * The Client is a real `NebulaClient`, refreshing off the platform host's cookie as a page's does,
 * logged in through Mesh's Registry (ADR-009 rung 2) and connected to `ResourcesHostDO`.
 */
import { describe, it, expect, vi } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { REGISTRY_INSTANCE_NAME } from '@lumenize/mesh/auth';
import { NebulaClient, ROOT_NODE_ID } from '@lumenize/resources/client';
import type { QueryDescriptor } from '@lumenize/resources';
import { PLATFORM } from '../../mesh/test/auth/test-helpers';
import { loginAt, uniqueScope, type Login } from '../../mesh/test/support/login';
import { ONTOLOGY_VERSION } from './test-worker';

/** A `NebulaClient` on `login`'s page, holding the platform host's refresh cookie as a browser does. */
async function pageClient(login: Login, beforeConnect?: (client: NebulaClient) => void): Promise<NebulaClient> {
  const browser = new Browser();
  browser.setCookie(login.cookie.name, login.cookie.value, { domain: new URL(PLATFORM).hostname, path: '/' });
  const page = browser.context(login.baseUrl);
  const client = new NebulaClient({
    instanceName: `${login.sub}.tab1`, baseUrl: login.baseUrl, platformOrigin: PLATFORM,
    ontologyVersion: ONTOLOGY_VERSION, fetch: page.fetch, WebSocket: page.WebSocket,
  });
  beforeConnect?.(client);
  await vi.waitFor(() => expect(client.connectionState).toBe('connected'), { timeout: 10000 });
  return client;
}

/** The host's subscription rows for one Client, by kind. */
async function rowsOf(host: string, clientAddress: string): Promise<Array<{ kind: string; dominion: number | null }>> {
  return runInDurableObject(env.STAR.getByName(host), (_i: unknown, ctx: DurableObjectState) =>
    ctx.storage.sql.exec(
      `SELECT kind, dominionOverHostAtSubscribe AS dominion FROM Subscriptions WHERE clientAddress = ? ORDER BY kind`,
      clientAddress,
    ).toArray() as Array<{ kind: string; dominion: number | null }>);
}

/** A Board and a Note on it, created by `client`; returns their ids. */
async function boardWithNote(client: NebulaClient): Promise<{ boardId: string; noteId: string }> {
  const boardId = crypto.randomUUID();
  const noteId = crypto.randomUUID();
  const outcome = await client.resources.transaction({
    [boardId]: { op: 'create', typeName: 'Board', nodeId: ROOT_NODE_ID, value: { title: 'b' } },
    [noteId]: { op: 'create', typeName: 'Note', nodeId: ROOT_NODE_ID, value: { title: 'n', board: boardId } },
  });
  expect(outcome.kind).toBe('committed');
  return { boardId, noteId };
}

describe('ClientResources restores its subscriptions', { timeout: 60000 }, () => {
  // MUTATIONS, each a loop of `#restoreSubscriptions` skipped in turn: the resource subscriptions,
  // the queries, the rosters, the org tree. Each leaves its kind's row missing after the reconnect.
  it('on the reconnect after the host reports them lost: resources, queries, rosters and the org tree', async () => {
    const universe = uniqueScope('r');
    const login = await loginAt(universe); // the universe's first login, its admin
    // The tree's query is opened before the first connection, as the factory opens it.
    using client = await pageClient(login, (c) => { void c.orgTree.open(); });
    const address = `STAR/${universe}/${client.lmz.instanceName}`;

    const { boardId, noteId } = await boardWithNote(client);
    using note = client.resources.subscribe('Note', noteId);
    await note.snapshot;
    const query: QueryDescriptor = { typeName: 'Note', nodeId: ROOT_NODE_ID, filter: { 'value.board': boardId } };
    using notes = client.resources.subscribeQuery(query);
    await notes.ready;
    using roster = client.subscribeQuerySubscribers(query);
    await roster.ready;
    // Two query rows: the notes, and the tree, which a tab holds as a query of its nodes.
    const every = ['query', 'query', 'resource', 'roster'];
    await vi.waitFor(async () => expect((await rowsOf(universe, address)).map((r) => r.kind)).toEqual(every));

    // What the host's reapers would have dropped after failed pushes, then an evicted host, whose
    // reconnecting Clients it has no record of, so each is told `subscriptionRequired: true`.
    await runInDurableObject(env.STAR.getByName(universe), (_i: unknown, ctx: DurableObjectState) => {
      ctx.storage.sql.exec('DELETE FROM Subscriptions WHERE clientAddress = ?', address);
    });
    expect(await rowsOf(universe, address)).toEqual([]);
    await runInDurableObject(env.STAR.getByName(universe), (_i: unknown, ctx: DurableObjectState) => {
      ctx.abort('a host evicted, in a test');
    }).catch(() => { /* the abort rejects the call that ordered it */ });
    await vi.waitFor(() => expect(client.connectionState).toBe('reconnecting'), { timeout: 5000 });
    await vi.waitFor(() => expect(client.connectionState).toBe('connected'), { timeout: 10000 });

    await vi.waitFor(async () => expect((await rowsOf(universe, address)).map((r) => r.kind)).toEqual(every),
      { timeout: 10000 });
  });

  // MUTATION: never mark the verdict changed in `onClaimsChange`, and the row keeps the admin's.
  it('on the reconnect after a token whose admin verdict changed', async () => {
    const universe = uniqueScope('r');
    const login = await loginAt(universe);
    using client = await pageClient(login);
    const address = `STAR/${universe}/${client.lmz.instanceName}`;
    const { noteId } = await boardWithNote(client);
    using note = client.resources.subscribe('Note', noteId);
    await note.snapshot;
    expect((await rowsOf(universe, address)).map((r) => r.dominion)).toEqual([1]);

    const claims = client.claims;
    await (env.AUTH_REGISTRY.getByName(REGISTRY_INSTANCE_NAME) as unknown as {
      setIdentityAdmin(sub: string, scopeAdmin: boolean, callerClaims: unknown): Promise<void>;
    }).setIdentityAdmin(claims.sub, false, claims);

    // The token lapses, so the next call rotates the socket onto a freshly minted, demoted one.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.setSystemTime(Date.now() + 20 * 60_000);
      // The org tree, which every member may read (ADR-008), so the call itself succeeds demoted.
      await client.lmz.callAsync('STAR', universe, (client.ctn() as any).resources.orgTree.getState());
      await vi.waitFor(async () => expect((await rowsOf(universe, address)).map((r) => r.dominion)).toEqual([0]),
        { timeout: 10000 });
    } finally {
      vi.useRealTimers();
    }
  });
});

/**
 * No method of `client.resources` or `client.orgTree` throws at the call, and a handle a subscribe
 * refuses holds nothing (ADR-026). In this lane because a Client with no ontology version, and a
 * count of the calls a Client sent, are states of the Client alone.
 */
describe('a method refuses through what it returns, never by throwing', { timeout: 60000 }, () => {
  /** A connected `NebulaClient` with no ontology version, as a page of an app with no resources. */
  async function versionlessClient(login: Login): Promise<NebulaClient> {
    const browser = new Browser();
    browser.setCookie(login.cookie.name, login.cookie.value, { domain: new URL(PLATFORM).hostname, path: '/' });
    const page = browser.context(login.baseUrl);
    const client = new NebulaClient({
      instanceName: `${login.sub}.tab1`, baseUrl: login.baseUrl, platformOrigin: PLATFORM,
      fetch: page.fetch, WebSocket: page.WebSocket,
    });
    await vi.waitFor(() => expect(client.connectionState).toBe('connected'), { timeout: 10000 });
    return client;
  }

  /** Each member, what it returns, and arguments it refuses. A member added later fails the pinned
   *  set until it is named here with its refusal. */
  const RESOURCES: Record<string, ['promise' | 'handle' | 'void', unknown[]]> = {
    write: ['void', ['Deal', 'nothing-subscribed']],
    subscribe: ['handle', ['Deal', crypto.randomUUID()]],
    createAndSubscribe: ['handle', ['Deal', crypto.randomUUID(), ROOT_NODE_ID, { title: 'x' }]],
    read: ['promise', ['Deal', crypto.randomUUID()]],
    query: ['promise', [{ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: {}, deleted: true }]],
    transaction: ['promise', [{ [crypto.randomUUID()]: { op: 'put', typeName: 'Deal', value: { title: 'x' } } }]],
    onTransactionResourceResolution: ['void', ['Deal', () => undefined]],
    transactionDebounce: ['void', ['Deal', { quietMs: 0 }]],
    unsubscribe: ['void', ['Deal', 'nothing-subscribed']],
    querySnapshots: ['promise', [{ typeName: 'Deal', nodeId: ROOT_NODE_ID }]],
    subscribeSnapshots: ['handle', [{ typeName: 'Deal', nodeId: ROOT_NODE_ID }]],
    subscribeQuery: ['handle', [{ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: {} }]],
    invite: ['promise', [[{ email: 'someone@example.com', grants: [] }]]],
    resetDevData: ['promise', []],
  };
  const ORG_TREE: Record<string, ['promise' | 'maybe-promise', unknown[]]> = {
    ensureNode: ['promise', ['', ROOT_NODE_ID, '', '']],
    addEdge: ['promise', [crypto.randomUUID(), crypto.randomUUID()]],
    removeEdge: ['promise', [crypto.randomUUID(), crypto.randomUUID()]],
    reparentNode: ['promise', [crypto.randomUUID(), ROOT_NODE_ID, crypto.randomUUID()]],
    deleteNode: ['promise', [crypto.randomUUID()]],
    undeleteNode: ['promise', [crypto.randomUUID()]],
    renameNode: ['promise', [crypto.randomUUID(), 'x']],
    relabelNode: ['promise', [crypto.randomUUID(), 'x']],
    setPermission: ['promise', [crypto.randomUUID(), 'nobody', 'read']],
    revokePermission: ['promise', [crypto.randomUUID(), 'nobody']],
    getState: ['promise', []],
    // A Client with no version holds no tree, so there is nothing to wait for.
    open: ['maybe-promise', []],
  };

  // Mutations: restore the throw in any one method, such as `query`'s `refuseListing` outside the
  // Promise, and it throws here; add a member to `client.orgTree` and the pinned set reds.
  it('each member of client.resources and client.orgTree returns a Promise, a handle or nothing, and throws nothing', async () => {
    using client = await versionlessClient(await loginAt(uniqueScope('t')));
    const resources = client.resources as unknown as Record<string, (...a: unknown[]) => unknown>;
    const tree = client.orgTree as unknown as Record<string, (...a: unknown[]) => unknown>;
    expect(Object.keys(resources).sort()).toEqual(Object.keys(RESOURCES).sort());
    expect(Object.keys(tree).sort()).toEqual(Object.keys(ORG_TREE).sort());

    const settled: Array<Promise<unknown>> = [];
    for (const [name, [kind, args]] of Object.entries(RESOURCES)) {
      let returned: unknown;
      expect(() => { returned = resources[name]!(...args); }, name).not.toThrow();
      if (kind === 'void') expect(returned, name).toBeUndefined();
      if (kind === 'promise') {
        expect(returned, name).toBeInstanceOf(Promise);
        settled.push((returned as Promise<unknown>).then(() => `${name} resolved`, () => undefined));
      }
      if (kind === 'handle') {
        const handle = returned as { ready?: Promise<unknown>; snapshot?: Promise<unknown> } & Disposable;
        const waited = handle.ready ?? handle.snapshot;
        expect(waited, name).toBeInstanceOf(Promise);
        settled.push(waited!.then(() => `${name} resolved`, () => undefined));
        expect(() => handle[Symbol.dispose](), name).not.toThrow();
      }
    }
    for (const [name, [kind, args]] of Object.entries(ORG_TREE)) {
      let returned: unknown;
      expect(() => { returned = tree[name]!(...args); }, name).not.toThrow();
      if (kind === 'promise') {
        expect(returned, name).toBeInstanceOf(Promise);
        settled.push((returned as Promise<unknown>).then(() => undefined, () => undefined));
      } else {
        expect(returned === undefined || returned instanceof Promise, name).toBe(true);
      }
    }
    let roster!: { ready: Promise<void> } & Disposable;
    expect(() => { roster = client.subscribeQuerySubscribers({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: {} }); }).not.toThrow();
    settled.push(roster.ready.then(() => 'roster resolved', () => undefined));
    roster[Symbol.dispose]();
    // Every refusal of a page with no version, or of an argument, rejected; none resolved.
    expect((await Promise.all(settled)).filter(Boolean)).toEqual([]);
  });

  // On a Client with a version, past the version refusal that answers first above. In this lane, as
  // the test above: each refusal is the Client's own, made before anything is sent.
  // Mutations: drop `#hashOf` from `subscribeQuery` → the null query throws at the call; drop the
  // roster's `onUnsendable` → its call throws at the call, and the repeat joins a hung entry.
  it('a query no host could run is refused through its Promise on a Client with a version, and holds nothing', async () => {
    using client = await pageClient(await loginAt(uniqueScope('t')));
    const nameOf = (p: Promise<unknown>) => p.then(() => 'resolved', (e: Error) => e.name);
    const bad = [undefined, null, { typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': Symbol('open') } }];
    const answers: string[] = [];
    for (const query of bad) {
      let handle!: { ready: Promise<void> } & Disposable;
      expect(() => { handle = client.resources.subscribeQuery(query as never); }).not.toThrow();
      answers.push(await nameOf(handle.ready));
      answers.push(await nameOf(client.resources.query(query as never)));
      let roster!: { ready: Promise<void> } & Disposable;
      expect(() => { roster = client.subscribeQuerySubscribers(query as never); }).not.toThrow();
      answers.push(await nameOf(roster.ready));
    }
    expect(answers).toEqual([
      'QueryError', 'QueryError', 'QueryError',
      'QueryError', 'QueryError', 'QueryError',
      'InvalidArgumentError', 'InvalidArgumentError', 'InvalidArgumentError',
    ]);
    // A roster whose query hashes but cannot be sent, a function in its filter, is refused too,
    // and holds nothing: a second subscribe of the same query is refused afresh, not left waiting.
    const unsendable = { typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': () => 'open' } } as never;
    for (const attempt of [1, 2]) {
      let roster!: { ready: Promise<void> } & Disposable;
      expect(() => { roster = client.subscribeQuerySubscribers(unsendable); }, `attempt ${attempt}`).not.toThrow();
      expect(await nameOf(roster.ready), `attempt ${attempt}`).toBe('InvalidArgumentError');
      roster[Symbol.dispose]();
    }
  });

  // Mutation: take the hold in `createAndSubscribe` before its check → the later subscribe's one
  // dispose leaves the resource held, and no unsubscribe is sent.
  it('a refused subscribe holds nothing and sends nothing, so a sound one and one dispose release it fully', async () => {
    using client = await pageClient(await loginAt(uniqueScope('t')));
    const { boardId } = await boardWithNote(client);
    const sent: string[] = [];
    const lmz = client.lmz as { call: (...a: unknown[]) => void; callAsync: (...a: unknown[]) => Promise<unknown> };
    const call = lmz.call.bind(lmz);
    const callAsync = lmz.callAsync.bind(lmz);
    lmz.call = (...a: unknown[]) => { sent.push(String(a[0])); return call(...a); };
    lmz.callAsync = (...a: unknown[]) => { sent.push(String(a[0])); return callAsync(...a); };

    const refused = client.resources.createAndSubscribe('Board', boardId, '', { title: 'b' });
    const reason = await refused.snapshot.then(() => undefined, (e: Error) => e);
    expect(reason?.name).toBe('InvalidArgumentError');
    expect(sent).toEqual([]);
    refused[Symbol.dispose]();
    expect(client.isSubscribed('Board', boardId)).toBe(false);

    const sound = client.resources.subscribe('Board', boardId);
    expect(await sound.snapshot).not.toBeNull();
    sound[Symbol.dispose]();
    expect(client.isSubscribed('Board', boardId)).toBe(false);
    expect(sent.length).toBe(2); // the subscribe and its unsubscribe
  });
});
