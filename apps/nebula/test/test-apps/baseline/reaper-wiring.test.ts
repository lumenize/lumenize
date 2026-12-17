/**
 * Every send the plane makes to a tab a subscriber row stands behind names one reaper,
 * `resourcesResults.onPushResult`, and a send the tab's host node reports gone removes every row of
 * that tab's address, of every kind. Each limb asserts the persisted rows.
 *
 * One reaper serves every such send: the message a commit sends, the tree's first snapshot and each
 * tree change after it, and a roster, the first one a new watcher gets and each change after it. The
 * two sends no row stands behind, a stale notice and a stream chunk, take `onPushUndelivered`, which
 * only logs. A reaper runs at the fire-back door of the host that sent, where a handler's throw is
 * only logged, so a continuation naming the WRONG handler compiles and fails silently.
 * `ResourcesHost` makes a MISNAMED reaper fail to compile (the `@ts-expect-error` below); only a row
 * assertion catches a wrong one.
 *
 * Why vitest-plugin rather than `/live`: the rows are server-internal state no client can read, and
 * reading them takes `runInDurableObject`. The path under test — the real host node reporting a
 * closed socket, the plane's send, the reaper on the host's `resourcesResults` — runs unchanged
 * in this lane.
 *
 * The first describe's limbs subscribe the doomed tab through the public API to a row of every kind,
 * close the tab (`disconnect()` sends no unsubscribe — the rows stay until a reaper takes them),
 * then cause one send, the message, a tree change or a roster change, and wait for every row to go.
 *
 * The first answer to a new subscriber, the tree's first snapshot or a Profile's, is sent inside the
 * subscriber's own subscribe, so no tab a test drives can be gone by then. Those limbs subscribe a
 * tab that never connected to its host node, by a hand-built envelope carrying a real admin's
 * claims: that host node answers the first snapshot with `ClientDisconnectedError`, which is the one
 * deterministic way to fail it. Mutation per limb: give the site the logging `onPushUndelivered`
 * instead. The first roster a new watcher gets shares `#sendRoster` with a roster change and is sent
 * the same way, inside the watcher's subscribe, so it has no limb of its own.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { setDebugSink, clearDebugSink, type DebugLogOutput } from '@lumenize/debug';
import { Browser } from '@lumenize/testing';
import { preprocess } from '@lumenize/structured-clone';
import { newContinuation } from '@lumenize/mesh';
import type { Continuation } from '@lumenize/mesh';
import { ROOT_NODE_ID, storedFormOf, storedHashOf } from '@lumenize/resources';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula';
import type { QueryDescriptor, ResourcesHost, SubscriptionKind, TransactionResult } from '@lumenize/resources';
import { adminClientAt, universeAdminClient, createInvitedClient, createSubject, uniqueStar, addressOfClient } from '../../test-helpers';
import { NebulaClientTest } from './index';
import type { StarTest } from './index';
import { splitAddress } from '@lumenize/mesh';
import { rawRpcStub } from '@lumenize/mesh/raw-rpc';

const VERSION = 'v1';
const TYPES = [
  'interface Parent { name: string }',
  'interface Child {\n/** @index */\nparent: Parent; label: string }',
].join('\n');

// ── Compile time: a continuation naming a reaper `ResourcesHost` lacks does not compile ──────
// The plane builds every reaper continuation as `this.#ctn<ResourcesHost>()`; this is that shape.
// `npm run type-check` enforces it: a stale directive — the name became valid, or the helper lost
// its typing — fails the check. Never invoked; it exists to be type-checked.
const typedCtn = <T,>() => newContinuation() as Continuation<T>;
void (() => {
  // @ts-expect-error — `onPushResults` is not a reaper on ResourcesHost's results
  typedCtn<ResourcesHost>().resourcesResults.onPushResults('sent-at');
  typedCtn<ResourcesHost>().resourcesResults.onPushResult('sent-at');
});

const uuid = () => crypto.randomUUID();

/** Rows of one kind a client holds in a host's `Subscriptions` table. */
async function rows(binding: 'STAR' | 'GALAXY', instance: string, kind: SubscriptionKind, clientAddress: string): Promise<number> {
  const stub: any = (env as any)[binding].getByName(instance);
  return (runInDurableObject as any)(stub, (_i: any, c: any) =>
    c.storage.sql.exec('SELECT COUNT(*) AS n FROM Subscriptions WHERE kind = ? AND clientAddress = ?', kind, clientAddress)
      .toArray()[0].n as number);
}

/** Close a tab without unsubscribing, and wait until it is closed. */
async function close(client: NebulaClientTest): Promise<void> {
  client.disconnect();
  await vi.waitFor(() => expect(client.connectionState).toBe('disconnected'));
}

async function commit(client: NebulaClientTest, star: string, ops: Parameters<NebulaClientTest['callStarTransaction']>[2]): Promise<void> {
  await client.callStarTransaction(star, VERSION, ops);
  await vi.waitFor(() => expect(client.callCompleted).toBe(true));
  expect(client.lastError).toBeUndefined();
  expect((client.lastResult as TransactionResult).ok).toBe(true);
}

/** A Star with the Parent/Child ontology, its star-scoped admin, and one Parent to hang Children on. */
async function starWithParent() {
  const star = uniqueStar();
  const { client: admin, accessToken } = await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com');
  admin.callStarInstallOntology(star, { version: VERSION, types: TYPES });
  await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
  expect(admin.lastError).toBeUndefined();
  const parent = uuid();
  await commit(admin, star, { [parent]: { op: 'create', typeName: 'Parent', nodeId: ROOT_NODE_ID, value: { name: 'p' } } });
  const query: QueryDescriptor = { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': parent } };
  return { star, admin, accessToken, parent, query };
}

/** Another tab of the Star's admin — a subscriber who can read everything. */
async function adminTab(star: string): Promise<NebulaClientTest> {
  return (await adminClientAt(NebulaClientTest, new Browser(), star, star, 'admin@example.com')).client;
}

const child = (parent: string, nodeId: string = ROOT_NODE_ID) =>
  ({ op: 'create' as const, typeName: 'Child', nodeId, value: { parent, label: 'c' } });

/** Every row a tab's address holds on a host, by kind, and the query moments left. */
async function everyRow(binding: 'STAR' | 'GALAXY', instance: string, clientAddress: string): Promise<Record<string, number>> {
  const stub: any = (env as any)[binding].getByName(instance);
  return (runInDurableObject as any)(stub, (_i: any, c: any) => {
    const out: Record<string, number> = { resource: 0, query: 0, roster: 0 };
    for (const r of c.storage.sql.exec('SELECT kind, COUNT(*) AS n FROM Subscriptions WHERE clientAddress = ? GROUP BY kind', clientAddress).toArray()) out[r.kind] = r.n;
    return out;
  });
}
async function momentRows(star: string, queryHash: string): Promise<number> {
  return (runInDurableObject as any)((env as any).STAR.getByName(star), (_i: any, c: any) =>
    c.storage.sql.exec('SELECT COUNT(*) AS n FROM QueryMoments WHERE queryHash = ?', queryHash).toArray()[0].n as number);
}

describe('a send that finds a tab gone removes every row of its address', () => {
  // MUTATION: remove only the row the failed send was for, and the tab's other kinds survive; drop
  // the roster broadcast after a removal, and the watcher keeps the person; keep a query's moment
  // with its last row, and the moment row is left.
  it.each([
    { send: 'the message' },
    { send: 'the tree\'s push' },
    { send: 'a roster\'s push' },
  ])('$send', async ({ send }) => {
    const { star, admin, accessToken, parent } = await starWithParent();
    // The member reads one node and subscribes to a Child there, whose row the reap must take
    // with the rest.
    const team = uuid();
    await admin.orgTree.ensureNode(team, ROOT_NODE_ID, 'team', 'Team');
    const query: QueryDescriptor = { typeName: 'Child', nodeId: team, filter: { 'value.parent': parent } };
    await createSubject(new Browser(), star, accessToken, 'member@example.com');
    const { client: doomed, payload } = await createInvitedClient(NebulaClientTest, new Browser(), star, star, 'member@example.com');
    await admin.orgTree.setPermission(team, payload.sub, 'read');
    const watcher = await adminTab(star);
    using roster = watcher.subscribeCurrentSubscribers(query);
    await roster.ready;

    const held = uuid();
    await commit(admin, star, { [held]: child(parent, team) });
    expect(await doomed.resources.subscribe('Child', held).snapshot).not.toBeNull();
    using list = doomed.resources.subscribeCurrent(query);
    await list.ready;
    using watch = doomed.subscribeCurrentSubscribers(query);
    await watch.ready;
    await doomed.holdTree();
    const id = addressOfClient(doomed);
    await vi.waitFor(() => expect(roster.subscribers.map((s) => s.sub)).toContain(payload.sub));
    // Two query rows: the list, and the tree, which a tab holds as a query of its nodes.
    expect(await everyRow('STAR', star, id)).toEqual({ resource: 1, query: 2, roster: 1 });

    await close(doomed);
    if (send === 'the message') await commit(admin, star, { [uuid()]: child(parent, team) });
    else if (send === 'the tree\'s push') await admin.orgTree.ensureNode(uuid(), ROOT_NODE_ID, 'n', 'Node');
    else {
      // A new data-subscriber's join grows the roster, which goes to every watcher, the gone tab among them.
      using joined = admin.resources.subscribeCurrent(query);
      await joined.ready;
    }

    await vi.waitFor(async () => expect(await everyRow('STAR', star, id)).toEqual({ resource: 0, query: 0, roster: 0 }));
    await vi.waitFor(() => expect(roster.subscribers.map((s) => s.sub)).not.toContain(payload.sub));
    expect(await momentRows(star, storedHashOf('current', query))).toBe(0);
    admin[Symbol.dispose](); watcher[Symbol.dispose]();
  });
});

/** The claims a real access token carries — its JWT payload. */
function claimsOf(accessToken: string): { sub: string } & Record<string, unknown> {
  return JSON.parse(atob(accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
}

/**
 * Run `chain` at `binding`/`instance` as a tab hosted on the Star `star` that never connected,
 * carrying `accessToken`'s claims, and return that tab's address. The Star holds no socket for it,
 * so it answers any push with `ClientDisconnectedError`.
 */
async function subscribeAsAbsentTab(
  binding: string, instance: string, star: string, accessToken: string, chain: unknown[],
): Promise<string> {
  const claims = claimsOf(accessToken);
  const tab = { type: 'LumenizeClient', bindingName: 'STAR', instanceName: `${star}/${claims.sub}.absent-${uuid().slice(0, 8)}` };
  const ack = await (env as any)[binding].getByName(instance).__executeOperation({
    version: 1,
    chain: preprocess(chain),
    callContext: {
      callChain: [tab],
      originAuth: { sub: claims.sub, claims },
    },
    metadata: { callee: { type: 'LumenizeDO', bindingName: binding, instanceName: instance } },
  });
  expect(ack).toEqual({ $ack: true });
  return `${tab.bindingName}/${tab.instanceName}`;
}

const through = (...path: string[]) => (...args: unknown[]) =>
  [...path.map((key) => ({ type: 'get', key })), { type: 'apply', args }];

describe('the first answer to a new subscriber reaps a tab that is already gone', () => {
  /** Whether the reaper's receipt names `tab`: the push it reaps for went to that address. */
  const reaped = (entries: DebugLogOutput[], tab: string) =>
    entries.some((e) => e.message === 'update not delivered' && e.data?.clientAddress === tab);

  it('a roster\'s first answer (onPushResult)', async () => {
    const entries: DebugLogOutput[] = [];
    setDebugSink((e) => entries.push(e));
    try {
      const { star, accessToken, query } = await starWithParent();
      const tab = await subscribeAsAbsentTab('STAR', star, star, accessToken, through('resources', 'subscribeCurrentSubscribers')(VERSION, query));
      await vi.waitFor(() => expect(reaped(entries, tab)).toBe(true));
      await vi.waitFor(async () => expect(await rows('STAR', star, 'roster', tab)).toBe(0));
    } finally {
      clearDebugSink();
    }
  });

  it('the Profile\'s first snapshot (onProfileBroadcastResult)', async () => {
    const entries: DebugLogOutput[] = [];
    setDebugSink((e) => entries.push(e));
    try {
      const { star, accessToken } = await starWithParent();
      const profileId = uuid();
      // Created first, through the consent route's own write: a Profile nobody has written stores no row.
      await rawRpcStub('PROFILE', profileId).setDisplayNames({ nickname: 'Ada' });
      const tab = await subscribeAsAbsentTab('PROFILE', profileId, star, accessToken, through('subscribe')());
      // Fixture guard: the push went to the tab's address, so its row was written under it.
      await vi.waitFor(() => expect(reaped(entries, tab)).toBe(true));
      await vi.waitFor(async () => {
        const n = await (runInDurableObject as any)((env as any).PROFILE.getByName(profileId), (_i: any, c: any) =>
          c.storage.sql.exec('SELECT COUNT(*) AS n FROM Subscribers').toArray()[0].n as number);
        expect(n).toBe(0);
      });
    } finally {
      clearDebugSink();
    }
  });
});

/**
 * A reaper's answer and the gone tab's re-subscribe race: the host node fires the failure back in the
 * turn it gives up, and the tab may come back and subscribe again while that fire-back is in flight.
 * The reaper deletes only a row no newer than the push that failed, which rides its continuation as
 * `sentAt`, so the re-subscribe's row survives.
 *
 * Why a hand-built fire-back: the window is the few milliseconds the fire-back spends in flight, and
 * no product path widens it, so neither a `/live` run nor a real host node in this lane can land the
 * re-subscribe inside it on demand. The fire-back is what the tab's host node sends, on a chain the host
 * started: the host's continuation, filled with `ClientDisconnectedError`, ending at the tab. Each
 * limb's second half is the positive control: the same fire-back with a later `sentAt` reaps.
 */
describe('a re-subscribe that lands before its reaper keeps its row', () => {
  afterEach(() => clearDebugSink());

  const gone = () => Object.assign(new Error('Client did not reconnect within grace period'), { name: 'ClientDisconnectedError' });
  const anHourBefore = (iso: string) => new Date(Date.parse(iso) - 3_600_000).toISOString();

  /** The fire-back a tab's host node sends `host` when a push to `tab` fails, filling `chain`. */
  async function fireBack(binding: string, host: string, tab: string, chain: unknown[]): Promise<void> {
    const node = { type: 'LumenizeDO', bindingName: binding, instanceName: host };
    const ack = await (env as any)[binding].getByName(host).__handleResponse({
      version: 1,
      chain: preprocess(chain),
      callContext: {
        callChain: [node, { type: 'LumenizeClient', ...splitAddress(tab) }],
      },
      metadata: { callee: node },
    });
    expect(ack).toEqual({ $ack: true });
  }

  /** Wait for the reaper's receipt for `tab`, logged whether or not it deleted anything. */
  async function receipt(entries: DebugLogOutput[], tab: string, count: number): Promise<void> {
    await vi.waitFor(() => expect(entries.filter((e) => e.message === 'update not delivered'
      && e.data?.clientAddress === tab).length).toBe(count));
  }

  // MUTATION: drop the `subscribedAt <= ?` guard, and the row the catch-up wrote goes.
  it('on a catch-up that wrote the row again', async () => {
    const entries: DebugLogOutput[] = [];
    setDebugSink((e) => entries.push(e));
    const { star, parent } = await starWithParent();
    const tab = await adminTab(star);
    const query: QueryDescriptor = { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': parent } };
    using list = tab.resources.subscribeCurrent(query); await list.ready;
    const id = addressOfClient(tab);
    // A send to the tab failed, and its reaper took the row.
    const failedAt = new Date().toISOString();
    await fireBack('STAR', star, id, through('resourcesResults', 'onPushResult')(failedAt, gone()));
    await receipt(entries, id, 1);
    expect(await rows('STAR', star, 'query', id)).toBe(0);
    // The tab comes back and catches up, which writes its row again, and a second reaper for that
    // same failed send arrives after it.
    const moment = (await tab.resources.read('Parent', parent))!.meta.validFrom;
    await tab.lmz.callAsync('STAR', star, tab.ctn<StarTest>().resources.catchUp(VERSION, [{ query: storedFormOf('current', query), moment }]));
    expect(await rows('STAR', star, 'query', id)).toBe(1);
    await fireBack('STAR', star, id, through('resourcesResults', 'onPushResult')(failedAt, gone()));
    await receipt(entries, id, 2);
    expect(await rows('STAR', star, 'query', id)).toBe(1);
    // Positive control: a send after the catch-up that fails takes it.
    await fireBack('STAR', star, id, through('resourcesResults', 'onPushResult')(new Date().toISOString(), gone()));
    await vi.waitFor(async () => expect(await rows('STAR', star, 'query', id)).toBe(0));
    tab[Symbol.dispose]();
  });

  it('on the Resources plane', async () => {
    const entries: DebugLogOutput[] = [];
    setDebugSink((e) => entries.push(e));
    const { star, parent } = await starWithParent();
    const tab = await adminTab(star);
    await tab.resources.subscribe('Parent', parent).snapshot;
    const id = addressOfClient(tab);
    const subscribedAt: string = await (runInDurableObject as any)((env as any).STAR.getByName(star), (_i: any, c: any) =>
      c.storage.sql.exec(`SELECT subscribedAt FROM Subscriptions WHERE kind = 'resource' AND clientAddress = ?`, id)
        .toArray()[0].subscribedAt);

    // A send made an hour before this row was written failed, and its reaper arrives now.
    await fireBack('STAR', star, id, through('resourcesResults', 'onPushResult')(anHourBefore(subscribedAt), gone()));
    await receipt(entries, id, 1);
    // MUTATION: drop the `subscribedAt <= ?` guard, and the newer row goes.
    expect(await rows('STAR', star, 'resource', id)).toBe(1);

    await fireBack('STAR', star, id, through('resourcesResults', 'onPushResult')(subscribedAt, gone()));
    await vi.waitFor(async () => expect(await rows('STAR', star, 'resource', id)).toBe(0));
    tab[Symbol.dispose]();
  });

  it('on a Profile', async () => {
    const entries: DebugLogOutput[] = [];
    setDebugSink((e) => entries.push(e));
    const { star } = await starWithParent();
    const tab = await adminTab(star);
    const profileId = uuid();
    // Created first, so the subscribe stores the row the reaper races for.
    await rawRpcStub('PROFILE', profileId).setDisplayNames({ nickname: 'Ada' });
    await tab.subscribeProfile(profileId).snapshot;
    const id = addressOfClient(tab);
    const profile = (env as any).PROFILE.getByName(profileId);
    const subscribedAt: string = await (runInDurableObject as any)(profile, (_i: any, c: any) =>
      c.storage.sql.exec('SELECT subscribedAt FROM Subscribers WHERE clientAddress = ?', id).toArray()[0].subscribedAt);
    const subscribers = async () => (runInDurableObject as any)(profile, (_i: any, c: any) =>
      c.storage.sql.exec('SELECT COUNT(*) AS n FROM Subscribers WHERE clientAddress = ?', id).toArray()[0].n as number);

    await fireBack('PROFILE', profileId, id, through('onProfileBroadcastResult')(anHourBefore(subscribedAt), gone()));
    await receipt(entries, id, 1);
    // MUTATION: drop the `subscribedAt <= ?` guard, and the newer row goes.
    expect(await subscribers()).toBe(1);

    await fireBack('PROFILE', profileId, id, through('onProfileBroadcastResult')(subscribedAt, gone()));
    await vi.waitFor(async () => expect(await subscribers()).toBe(0));
    tab[Symbol.dispose]();
  });
});
