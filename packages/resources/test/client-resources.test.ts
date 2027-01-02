/**
 * `ClientResources` restores what a Client subscribed to when its host may have lost it: on every
 * new connection, and on the reconnect after a token whose admin verdict changed.
 *
 * vitest-plugin rather than `/live`, for what each limb has to do that no running system lets a
 * scenario do on demand. The first deletes the host's subscription rows, standing in for the
 * reapers a failed push would have run, then reads the rows back from the host's storage.
 * The second demotes an admin, which no product path does yet, and lets the token lapse on a clock
 * the Worker and every Durable Object follow (`vi.setSystemTime`). `resubscribe-when-lost` drives the
 * losses a scenario can cause, through Nebula's pages.
 *
 * The Client is a real `NebulaClient`, refreshing off the platform host's cookie as a page's does,
 * logged in through Mesh's Registry (ADR-009 rung 2) and connected to `ResourcesHostDO`.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { REGISTRY_INSTANCE_NAME } from '@lumenize/mesh/auth';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { NebulaClient, ROOT_NODE_ID, SYNC_SUBSCRIPTIONS_MAX } from '@lumenize/resources/client';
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
async function rowsOf(host: string, clientAddress: string): Promise<Array<{ kind: string; topic: string; dominion: number | null }>> {
  return runInDurableObject(env.STAR.getByName(host), (_i: unknown, ctx: DurableObjectState) =>
    ctx.storage.sql.exec(
      `SELECT kind, topic, dominionOverHost AS dominion FROM Subscriptions WHERE clientAddress = ? ORDER BY kind, topic`,
      clientAddress,
    ).toArray() as Array<{ kind: string; topic: string; dominion: number | null }>);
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
  // MUTATIONS: send no batch on a new connection, and the resource and query rows stay missing.
  // Send no roster again, and the roster's row stays missing.
  it('on every new connection: resources, queries, rosters and the org tree', async () => {
    const universe = uniqueScope('r');
    const login = await loginAt(universe); // the universe's first login, its admin
    // The tree's query is opened before the first connection, as the factory opens it.
    using client = await pageClient(login, (c) => { void c.orgTree.open(); });
    const address = `STAR/${universe}/${client.lmz.instanceName}`;

    const { boardId, noteId } = await boardWithNote(client);
    using note = client.resources.subscribe('Note', noteId);
    await note.snapshot;
    const query: QueryDescriptor = { typeName: 'Note', nodeId: ROOT_NODE_ID, filter: { 'value.board': boardId } };
    using notes = client.resources.subscribeCurrent(query);
    await notes.ready;
    using roster = client.subscribeCurrentSubscribers(query);
    await roster.ready;
    // Two query rows: the notes, and the tree, which a tab holds as a query of its nodes.
    const every = ['query', 'query', 'resource', 'roster'];
    await vi.waitFor(async () => expect((await rowsOf(universe, address)).map((r) => r.kind)).toEqual(every));

    // What the host's reapers would have dropped after failed pushes. Nothing tells the Client so,
    // and the socket closes and comes back inside the grace period.
    await runInDurableObject(env.STAR.getByName(universe), (_i: unknown, ctx: DurableObjectState) => {
      ctx.storage.sql.exec('DELETE FROM Subscriptions WHERE clientAddress = ?', address);
    });
    expect(await rowsOf(universe, address)).toEqual([]);
    await runInDurableObject(env.STAR.getByName(universe), (_i: unknown, ctx: DurableObjectState) => {
      for (const ws of ctx.getWebSockets()) ws.close(4000, 'the network dropped');
    });
    await vi.waitFor(() => expect(client.connectionState).toBe('reconnecting'), { timeout: 5000 });
    await vi.waitFor(() => expect(client.connectionState).toBe('connected'), { timeout: 10000 });

    await vi.waitFor(async () => expect((await rowsOf(universe, address)).map((r) => r.kind)).toEqual(every),
      { timeout: 10000 });
  });

  // The admin keeps a grant at one node and none at the other, so the batch the demoted token's
  // new connection sends keeps the Board and the list at the granted node, the list's row now with
  // the plain verdict, and is refused the Board and the list at the other. A resource's row holds
  // no verdict.
  // MUTATIONS: let the batch keep a query row whose verdict differs → the granted list's row stays
  // at 1. Leave a denied resource subscriber's row → the hidden Board's row stays.
  it('on the reconnect after a token whose admin verdict changed', async () => {
    const universe = uniqueScope('r');
    const login = await loginAt(universe);
    using client = await pageClient(login);
    const address = `STAR/${universe}/${client.lmz.instanceName}`;
    const granted = await boardOnNode(client, 'granted');
    const hidden = await boardOnNode(client, 'hidden');
    await client.orgTree.setPermission(granted.nodeId, login.sub, 'read');
    using kept = client.resources.subscribe('Board', granted.boardId);
    using lost = client.resources.subscribe('Board', hidden.boardId);
    const grantedList: QueryDescriptor = { typeName: 'Board', nodeId: granted.nodeId, filter: {} };
    const hiddenList: QueryDescriptor = { typeName: 'Board', nodeId: hidden.nodeId, filter: {} };
    using keptList = client.resources.subscribeCurrent(grantedList);
    using lostList = client.resources.subscribeCurrent(hiddenList);
    await Promise.all([kept.snapshot, lost.snapshot, keptList.ready, lostList.ready]);
    const rows = async () => (await rowsOf(universe, address)).map((r) => [r.kind, r.dominion]);
    expect(await rows()).toEqual([['query', 1], ['query', 1], ['resource', null], ['resource', null]]);

    const claims = client.claims;
    await (env.AUTH_REGISTRY.getByName(REGISTRY_INSTANCE_NAME) as unknown as {
      setIdentityAdmin(sub: string, scopeAdmin: boolean, callerClaims: unknown): Promise<void>;
    }).setIdentityAdmin(claims.sub, false, claims);

    // The token lapses, so the next call rotates the socket onto a freshly minted, demoted one.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.setSystemTime(Date.now() + 20 * 60_000);
      // The org tree, which every member may read (ADR-008), so the call itself succeeds demoted.
      await client.lmz.callAsync('STAR', universe, (client.ctn() as any).resources.orgTree().getState());
      await vi.waitFor(async () => expect(await rows(), 'the demoted batch keeps the granted list\'s row, with the plain verdict, and the granted Board\'s')
        .toEqual([['query', 0], ['resource', null]]), { timeout: 10000 });
      expect((await rowsOf(universe, address)).map((r) => r.topic)).toEqual([expect.any(String), granted.boardId]);
      expect([lost.readError?.name, lostList.readError?.name, kept.readError, keptList.readError])
        .toEqual(['PermissionDeniedError', 'PermissionDeniedError', undefined, undefined]);
      expect(keptList.resourceIds).toEqual([granted.boardId]);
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
describe('a batch that times out while connected', { timeout: 60000 }, () => {
  const failed: unknown[] = [];
  const answered: string[] = [];
  beforeEach(() => {
    failed.length = 0;
    answered.length = 0;
    setDebugSink((entry) => {
      if (entry.namespace === 'lumenize.nebula-client' && entry.message === 'a batch failed, so it is sent again') failed.push(entry.data);
      if (entry.namespace === 'nebula.Resources.sync' && entry.message === 'sync answered') answered.push((entry.data as { clientAddress: string }).clientAddress);
    });
  });
  afterEach(() => clearDebugSink());

  // In-lane rather than `/live`: the timeout is a batch that outlasts the Client's wait while the
  // socket stays up, which only holding the host's input gate from inside it arranges.
  // `catch-up-keeps-failing` drives the failure limit on the running system.
  // Mutations: reject the batch's handles on a failed batch, and `getState` rejects with the
  // TimeoutError. Send nothing after a failed batch, and `getState` never settles.
  it('sends the batch again at once, and the tree read waits for it rather than failing', async () => {
    const universe = uniqueScope('rr');
    const login = await loginAt(universe);
    const browser = new Browser();
    browser.setCookie(login.cookie.name, login.cookie.value, { domain: new URL(PLATFORM).hostname, path: '/' });
    const page = browser.context(login.baseUrl);
    using client = new NebulaClient({
      instanceName: `${login.sub}.tab1`, baseUrl: login.baseUrl, platformOrigin: PLATFORM,
      ontologyVersion: ONTOLOGY_VERSION, fetch: page.fetch, WebSocket: page.WebSocket, subscribeTimeoutMs: 1500,
    });
    await vi.waitFor(() => expect(client.connectionState).toBe('connected'), { timeout: 10000 });
    // A versioned read first, so the host has installed its version before it is held.
    expect(await client.resources.read('Board', crypto.randomUUID())).toBeNull();

    // Hold the host past the Client's 1500 ms wait, and less than twice it, so the first batch
    // times out while the socket stays up and the one sent after it is answered.
    let holding = false;
    const held = runInDurableObject(env.STAR.getByName(universe), (_i: unknown, ctx: DurableObjectState) => {
      holding = true;
      void ctx.blockConcurrencyWhile(() => new Promise((r) => setTimeout(r, 2200)));
    });
    await vi.waitFor(() => expect(holding).toBe(true));
    expect(Object.keys(await client.orgTree.getState())).toContain(ROOT_NODE_ID);
    expect(failed).toHaveLength(1);
    expect(client.connectionState).toBe('connected');
    await held;
    // The timed-out batch was answered too, once the hold ended, and the Client dropped that
    // answer: the host logs both batches.
    const address = `STAR/${universe}/${client.lmz.instanceName}`;
    await vi.waitFor(() => expect(answered.filter((a) => a === address).length).toBeGreaterThanOrEqual(2));
  });
});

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
  const RESOURCES: Record<string, ['promise' | 'handle' | 'void' | 'value', unknown[]]> = {
    write: ['void', ['Deal', 'nothing-subscribed']],
    subscribe: ['handle', ['Deal', crypto.randomUUID()]],
    createAndSubscribe: ['handle', ['Deal', crypto.randomUUID(), ROOT_NODE_ID, { title: 'x' }]],
    read: ['promise', ['Deal', crypto.randomUUID()]],
    // Each list call refuses a filter that names its clause's `meta.latest`.
    queryCurrent: ['promise', [{ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'meta.latest': false } }]],
    queryLatest: ['promise', [{ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'meta.latest': false } }]],
    queryDeleted: ['promise', [{ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'meta.latest': false } }]],
    transaction: ['promise', [{ [crypto.randomUUID()]: { op: 'update', typeName: 'Deal', value: { title: 'x' } } }]],
    onTransactionResourceResolution: ['void', ['Deal', () => undefined]],
    transactionDebounce: ['void', ['Deal', { quietMs: 0 }]],
    unsubscribe: ['void', ['Deal', 'nothing-subscribed']],
    querySnapshots: ['promise', [{ typeName: 'Deal', nodeId: ROOT_NODE_ID }]],
    subscribeCurrent: ['handle', [{ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'meta.latest': false } }]],
    subscribeLatest: ['handle', [{ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'meta.latest': false } }]],
    subscribeDeleted: ['handle', [{ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'meta.latest': false } }]],
    invite: ['promise', [[{ email: 'someone@example.com', grants: [] }]]],
    resetDevData: ['promise', []],
    // A Client with no version holds no tree, so it holds nothing at any node.
    permissionAt: ['value', [crypto.randomUUID()]],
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
    checkPermission: ['promise', [crypto.randomUUID(), 'read', '']],
    // A Client with no version holds no tree, so there is nothing to wait for.
    open: ['maybe-promise', []],
  };
  // Each refuses its argument: `upload` wants a File or a Blob, and `url` a resource's id.
  const FILES: Record<string, unknown[]> = {
    upload: [undefined, { nodeId: ROOT_NODE_ID }],
    url: ['', { id: crypto.randomUUID(), name: 'x', type: 'image/png', size: 1 }],
  };

  // Mutations: restore the throw in any one method, such as `queryCurrent`'s `refuseClauseKeys`
  // outside the Promise, and it throws here; add a member to `client.orgTree` and the pinned set reds.
  it('each member of client.resources and client.orgTree returns a Promise, a handle, a value or nothing, and throws nothing', async () => {
    using client = await versionlessClient(await loginAt(uniqueScope('t')));
    const resources = client.resources as unknown as Record<string, (...a: unknown[]) => unknown>;
    const tree = client.orgTree as unknown as Record<string, (...a: unknown[]) => unknown>;
    expect(Object.keys(resources).sort()).toEqual([...Object.keys(RESOURCES), 'files'].sort());
    expect(Object.keys(tree).sort()).toEqual(Object.keys(ORG_TREE).sort());
    const files = client.resources.files as unknown as Record<string, (...a: unknown[]) => unknown>;
    expect(Object.keys(files).sort()).toEqual(Object.keys(FILES).sort());
    // `permissionAt` answers for the page's own tree alone, and `files` asks the page's own host for
    // tickets, so another mesh node's surface has neither.
    // Mutation: hand `instance.api` back whole in `surfaceOf`, and each surface has both.
    for (const target of [{ bindingName: 'GALAXY', instanceName: 'acme.crm' }, client.resolveAddress()!]) {
      expect(Object.keys(client.at(target).resources), JSON.stringify(target)).not.toContain('permissionAt');
      expect(Object.keys(client.at(target).resources), JSON.stringify(target)).not.toContain('files');
    }

    const settled: Array<Promise<unknown>> = [];
    for (const [name, [kind, args]] of Object.entries(RESOURCES)) {
      let returned: unknown;
      expect(() => { returned = resources[name]!(...args); }, name).not.toThrow();
      if (kind === 'void') expect(returned, name).toBeUndefined();
      // A Client with no version holds no tree, so `permissionAt` answers `undefined`: wait.
      if (kind === 'value') expect(returned, name).toBeUndefined();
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
    for (const [name, args] of Object.entries(FILES)) {
      let returned: unknown;
      expect(() => { returned = files[name]!(...args); }, `files.${name}`).not.toThrow();
      expect(returned, `files.${name}`).toBeInstanceOf(Promise);
      settled.push((returned as Promise<unknown>).then(() => `files.${name} resolved`, () => undefined));
    }
    let roster!: { ready: Promise<void> } & Disposable;
    expect(() => { roster = client.subscribeCurrentSubscribers({ typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: {} }); }).not.toThrow();
    settled.push(roster.ready.then(() => 'roster resolved', () => undefined));
    roster[Symbol.dispose]();
    // Every refusal of a page with no version, or of an argument, rejected; none resolved.
    expect((await Promise.all(settled)).filter(Boolean)).toEqual([]);
  });

  // On a Client with a version, past the version refusal that answers first above. In this lane, as
  // the test above: each refusal is the Client's own, made before anything is sent.
  // Mutations: drop `#hashOf` from `subscribeCurrent` → the null query throws at the call; drop the
  // roster's `onUnsendable` → its call throws at the call, and the repeat joins a hung entry.
  it('a query no host could run is refused through its Promise on a Client with a version, and holds nothing', async () => {
    using client = await pageClient(await loginAt(uniqueScope('t')));
    const nameOf = (p: Promise<unknown>) => p.then(() => 'resolved', (e: Error) => e.name);
    const bad = [undefined, null, { typeName: 'Deal', nodeId: ROOT_NODE_ID, filter: { 'value.stage': Symbol('open') } }];
    const answers: string[] = [];
    for (const query of bad) {
      let handle!: { ready: Promise<void> } & Disposable;
      expect(() => { handle = client.resources.subscribeCurrent(query as never); }).not.toThrow();
      answers.push(await nameOf(handle.ready));
      answers.push(await nameOf(client.resources.queryCurrent(query as never)));
      let roster!: { ready: Promise<void> } & Disposable;
      expect(() => { roster = client.subscribeCurrentSubscribers(query as never); }).not.toThrow();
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
      expect(() => { roster = client.subscribeCurrentSubscribers(unsendable); }, `attempt ${attempt}`).not.toThrow();
      expect(await nameOf(roster.ready), `attempt ${attempt}`).toBe('InvalidArgumentError');
      roster[Symbol.dispose]();
    }
  });

  // Mutation: take the hold in `createAndSubscribe` before its check → the later subscribe's one
  // dispose leaves the resource held.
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
    // The subscribe's batch, and the batch the dispose starts, which drops the host's row.
    await vi.waitFor(() => expect(sent.length).toBe(2));
  });

  // In this lane rather than `/live`: a page holding a thousand subscriptions at one mesh node is a
  // state no scenario builds, and the host's rows are server-internal. Each refusal is the Client's
  // own, made before anything is sent, since the host refuses a batch past the cap as a whole.
  // MUTATIONS: let the count reach one past the cap, and the host refuses the batch naming 1001.
  // Refuse a subscribe of a resource or a list the page already holds, and that subscribe rejects.
  it('a subscription past the cap rejects at once, one the page already holds does not, and one fits once another is disposed', async () => {
    const universe = uniqueScope('t');
    using client = await pageClient(await loginAt(universe));
    const address = `STAR/${universe}/${client.lmz.instanceName}`;
    const reasonOf = (p: Promise<unknown>) => p.then(() => 'resolved', (e: Error) => `${e.name}: ${e.message}`);
    const ids = Array.from({ length: SYNC_SUBSCRIPTIONS_MAX - 1 }, () => crypto.randomUUID());
    const held = ids.map((id) => client.resources.subscribe('Board', id));
    const boards: QueryDescriptor = { typeName: 'Board', nodeId: ROOT_NODE_ID };
    using list = client.resources.subscribeCurrent(boards);

    using pastById = client.resources.subscribe('Board', crypto.randomUUID());
    using pastList = client.resources.subscribeCurrent({ typeName: 'Note', nodeId: ROOT_NODE_ID });
    const past = `QuotaExceededError: A page holds at most ${SYNC_SUBSCRIPTIONS_MAX} subscriptions at one mesh node. Dispose of one before subscribing to another`;
    expect([await reasonOf(pastById.snapshot), await reasonOf(pastList.ready)], 'a subscription past the cap must reject on the Client').toEqual([past, past]);

    using againById = client.resources.subscribe('Board', ids[0]!);
    using againList = client.resources.subscribeCurrent(boards);
    expect([await reasonOf(againById.snapshot), await reasonOf(againList.ready), await reasonOf(list.ready)],
      'a subscribe of what the page already holds must add nothing').toEqual(['resolved', 'resolved', 'resolved']);
    // The batch named the thousand the page holds, and the host keeps a row for each.
    await vi.waitFor(async () => expect((await rowsOf(universe, address)).length).toBe(SYNC_SUBSCRIPTIONS_MAX), { timeout: 20000 });

    held[1]![Symbol.dispose]();
    using fits = client.resources.subscribe('Board', crypto.randomUUID());
    expect(await reasonOf(fits.snapshot), 'one more must fit once another is disposed').toBe('resolved');
    for (const handle of held) handle[Symbol.dispose]();
  });
});

/** A node under the root and a Board on it, made by `admin`; returns their ids. */
async function boardOnNode(admin: NebulaClient, slug: string): Promise<{ nodeId: string; boardId: string }> {
  const nodeId = crypto.randomUUID();
  const boardId = crypto.randomUUID();
  await admin.orgTree.ensureNode(nodeId, ROOT_NODE_ID, slug, slug);
  const outcome = await admin.resources.transaction({ [boardId]: { op: 'create', typeName: 'Board', nodeId, value: { title: slug } } });
  expect(outcome.kind).toBe('committed');
  return { nodeId, boardId };
}

/** Write the Board a new title as `admin`, which pushes it to every subscriber of it. */
async function retitle(admin: NebulaClient, boardId: string, title: string): Promise<void> {
  const current = await admin.resources.read('Board', boardId);
  const outcome = await admin.resources.transaction({ [boardId]: { op: 'update', typeName: 'Board', ifUnchangedSince: current!.meta.validFrom, value: { title } } });
  expect(outcome.kind).toBe('committed');
}

/** The Error's name and node, or `'resolved'` when the Promise resolved. */
const deniedAt = (p: Promise<unknown>) => p.then(() => 'resolved', (e: Error & { nodeId?: string }) => [e.name, e.nodeId]);

// vitest-plugin rather than `/live`: a host's subscription rows and what a Client still holds
// after a dispose are states no page shows. `client-outcome` drives what a page sees of the same
// refusals (ADR-026).
describe('a subscription the caller cannot read', { timeout: 60000 }, () => {
  // MUTATIONS: write the row for a resource the batch denies → the first rows read holds one. Keep
  // a denied resource's row in the batch → the row outlives the batch that denied it. Resolve a
  // denied first answer in `#endResource` → the two subscribes' rejection reds.
  it('rejects and leaves no row, and one a later write shuts out ends and loses its row', async () => {
    const universe = uniqueScope('d');
    using admin = await pageClient(await loginAt(universe));
    const memberLogin = await loginAt(universe);
    const readable = await boardOnNode(admin, 'a');
    const hidden = await boardOnNode(admin, 'b');
    await admin.orgTree.setPermission(readable.nodeId, memberLogin.sub, 'read');
    using member = await pageClient(memberLogin);
    const address = `STAR/${universe}/${member.lmz.instanceName}`;

    // Two subscribes in flight at once: the first answer ends the subscription and rejects the
    // second's pending attempt, and the first's own attempt rejects from its answer.
    const refused = member.resources.subscribe('Board', hidden.boardId);
    const again = member.resources.subscribe('Board', hidden.boardId);
    expect(await Promise.all([deniedAt(refused.snapshot), deniedAt(again.snapshot)]))
      .toEqual([['PermissionDeniedError', hidden.nodeId], ['PermissionDeniedError', hidden.nodeId]]);
    expect([refused.readError?.name, member.isSubscribed('Board', hidden.boardId)]).toEqual(['PermissionDeniedError', false]);
    expect(await rowsOf(universe, address), 'a refused subscribe must leave no row').toEqual([]);

    using held = member.resources.subscribe('Board', readable.boardId);
    expect(await held.snapshot).not.toBeNull();
    let changes = 0;
    held.onChange(() => { changes += 1; });
    expect((await rowsOf(universe, address)).map((r) => r.kind)).toEqual(['resource']);

    // A revoke sends a message only to the lists under its node, so the row stays until a write to
    // the Board starts a batch.
    await admin.orgTree.revokePermission(readable.nodeId, memberLogin.sub);
    expect((await rowsOf(universe, address)).map((r) => r.kind)).toEqual(['resource']);
    await retitle(admin, readable.boardId, 'renamed');
    await vi.waitFor(() => expect([held.readError?.name, (held.readError as { nodeId?: string } | undefined)?.nodeId]).toEqual(['PermissionDeniedError', readable.nodeId]));
    expect([changes, member.isSubscribed('Board', readable.boardId)]).toEqual([1, false]);
    expect(await rowsOf(universe, address), 'the row must go with the batch that denied it').toEqual([]);
  });

  // MUTATIONS: drop the identity check in a resource handle's dispose → the later subscribe is
  // released, so `isSubscribed` answers false. The same in a query handle's dispose → the later
  // list never holds the new Board.
  it('ends a handle whose dispose then leaves a later subscription of the same resource or query held', async () => {
    const universe = uniqueScope('d');
    using admin = await pageClient(await loginAt(universe));
    const memberLogin = await loginAt(universe);
    const { nodeId, boardId } = await boardOnNode(admin, 'a');
    await admin.orgTree.setPermission(nodeId, memberLogin.sub, 'read');
    using member = await pageClient(memberLogin);
    const address = `STAR/${universe}/${member.lmz.instanceName}`;
    const query: QueryDescriptor = { typeName: 'Board', nodeId, filter: {} };

    const first = member.resources.subscribe('Board', boardId);
    const firstList = member.resources.subscribeCurrent(query);
    await first.snapshot;
    await firstList.ready;
    // The revoke ends the list, and the write after it ends the resource's subscription.
    await admin.orgTree.revokePermission(nodeId, memberLogin.sub);
    await retitle(admin, boardId, 'hidden');
    await vi.waitFor(() => expect([first.readError?.name, firstList.readError?.name]).toEqual(['PermissionDeniedError', 'PermissionDeniedError']));

    await admin.orgTree.setPermission(nodeId, memberLogin.sub, 'read');
    using second = member.resources.subscribe('Board', boardId);
    using secondList = member.resources.subscribeCurrent(query);
    expect(await second.snapshot).not.toBeNull();
    await secondList.ready;
    // A grant brings nothing back to an ended handle.
    expect([first.readError?.name, firstList.readError?.name, firstList.resourceIds]).toEqual(['PermissionDeniedError', 'PermissionDeniedError', undefined]);

    first[Symbol.dispose]();
    firstList[Symbol.dispose]();
    expect(member.isSubscribed('Board', boardId)).toBe(true);
    const another = crypto.randomUUID();
    const made = await admin.resources.transaction({ [another]: { op: 'create', typeName: 'Board', nodeId, value: { title: 'another' } } });
    expect(made.kind).toBe('committed');
    await vi.waitFor(() => expect([...secondList.resourceIds!].sort()).toEqual([boardId, another].sort()));
    expect((await rowsOf(universe, address)).map((r) => r.kind)).toEqual(['query', 'resource']);
  });
});
