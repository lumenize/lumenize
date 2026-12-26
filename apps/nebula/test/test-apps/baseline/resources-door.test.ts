/**
 * The door: each host's one `@mesh() get resources` hands the wire the plane's request surface,
 * and the surface derives what a caller may not state.
 *
 * Each limb runs on both hosts, because each host is one door onto the same plane:
 *   - the per-op entries are gone — refused as ABSENT — while the same caller's chain through the
 *     door succeeds, which shows the refusal was not for passage;
 *   - each host's own `@mesh()` surface, read off its prototype the way the entry rule reads it;
 *   - `requests` exposes exactly its members, and none of them leads back to the plane;
 *   - a trailing address a caller appends is ignored: it drops no one else's row and writes no
 *     row under another client's address or a binding the caller chose;
 *   - a chain no client originated is refused and writes nothing;
 *   - on the Galaxy, a Star-tier caller with no grant is told `permission` as a resolved result,
 *     and a grant opens the same method;
 *   - the response leg: each host's `resourcesResults` is an undecorated getter, no reaper or forward
 *     is left on the host, `results` exposes exactly its members, and from the wire the old reaper
 *     address is refused as absent and `resourcesResults` as not mesh-callable. That the reapers and
 *     the invite answer still RUN through it is shown where each lands: a reap on the local path
 *     in `reaper-wiring.test.ts`, the invite's grant on the fire-back path in `node-invite.test.ts`.
 *
 * In-lane rather than `/live` because every limb asserts a server-side row, a prototype, or a
 * surface object no client can see; the admitted/refused pair also runs live, as a limb of
 * `passage-not-dominion`.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { preprocess } from '@lumenize/structured-clone';
import { isMeshCallable } from '@lumenize/mesh';
import {
  Star,
  Galaxy,
  Universe,
  MESSAGES_NODE_ID,
  CHAT_MESSAGE_ONTOLOGY_VERSION,
  DEFAULT_CHAT_ID,
} from '@lumenize/nebula';
import { ABOUT_ID, ABOUT_NODE_ID, Resources, ROOT_NODE_ID, storedFormOf, storedHashOf } from '@lumenize/resources';
import type { OrgNodes, QueryDescriptor, SyncPage, TransactionResult } from '@lumenize/resources';
import { adminClientAt, universeAdminClient, createSubject, createInvitedClient, addressOfClient } from '../../test-helpers';
import { NebulaClientTest, StudioClientTest } from './index';

const uuid = () => crypto.randomUUID();
const TYPES = 'interface TestResource { title: string }\ninterface Parent { name: string }\ninterface Child {\n/** @index */\nparent: Parent; label: string }';
const CHAT_QUERY: QueryDescriptor = { typeName: 'Message', nodeId: MESSAGES_NODE_ID, filter: { 'value.chat': DEFAULT_CHAT_ID } };

type SinkEntry = { namespace: string; level: string; message: string; data?: Record<string, unknown> };
let sink: SinkEntry[] = [];
beforeEach(() => { sink = []; setDebugSink((e) => sink.push(e as unknown as SinkEntry)); });
afterEach(() => clearDebugSink());

/** The message a mesh call was refused with, or `null` when it succeeded. */
async function refusal(p: Promise<unknown>): Promise<string | null> {
  try { await p; return null; } catch (e) { return e instanceof Error ? e.message : String(e); }
}

/** One host under test: where it lives, the version it serves, a resource and a query on it, and
 *  a way to mint another client of the same identity (a fresh tab). */
interface Host {
  binding: 'STAR' | 'GALAXY';
  scope: string;
  version: string;
  client(): Promise<NebulaClientTest>;
  /** A `create` op the admin identity is allowed to commit. */
  createOp(): Record<string, any>;
  /** An `update` that changes the resource `rid`. */
  updateOp(rid: string, version: string): Record<string, any>;
  query: QueryDescriptor;
  resourceType: string;
}

async function starHost(): Promise<Host> {
  const scope = `door-${uuid().slice(0, 8)}.app.tenant-a`;
  const client = () => adminClientAt(NebulaClientTest, new Browser(), scope, scope, 'admin@example.com').then((r) => r.client);
  const admin = await client();
  admin.callStarInstallOntology(scope, { version: 'v1', types: TYPES });
  await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
  expect(admin.lastError).toBeUndefined();
  admin[Symbol.dispose]();
  return {
    binding: 'STAR', scope, version: 'v1', client, resourceType: 'TestResource',
    createOp: () => ({ op: 'create', typeName: 'TestResource', nodeId: ROOT_NODE_ID, value: { title: 'made' } }),
    updateOp: (_rid, version) => ({ op: 'update', ifUnchangedSince: version, value: { title: `edit-${uuid().slice(0, 4)}` } }),
    query: { typeName: 'Child', nodeId: ROOT_NODE_ID, filter: { 'value.parent': uuid() } },
  };
}

async function galaxyHost(): Promise<Host> {
  const scope = `door-${uuid().slice(0, 8)}.app`;
  const client = () => universeAdminClient(
    NebulaClientTest, new Browser(), scope, scope, 'admin@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION,
  ).then((r) => r.client);
  return {
    binding: 'GALAXY', scope, version: CHAT_MESSAGE_ONTOLOGY_VERSION, client, resourceType: 'Message',
    createOp: () => ({ op: 'create', typeName: 'Message', nodeId: MESSAGES_NODE_ID, value: { chat: DEFAULT_CHAT_ID, content: 'made' } }),
    updateOp: (_rid, version) => ({ op: 'update', ifUnchangedSince: version, value: { chat: DEFAULT_CHAT_ID, content: `edit-${uuid().slice(0, 4)}` } }),
    query: CHAT_QUERY,
  };
}

const HOSTS = [
  { name: 'Star', make: starHost },
  { name: 'Galaxy', make: galaxyHost },
] as const;

/** The resource plane's rows of one kind held by `clientAddress` on a host. */
async function rowsOf(host: Host, kind: string, clientAddress: string): Promise<unknown[]> {
  const stub = (env as any)[host.binding].getByName(host.scope);
  return (runInDurableObject as any)(stub, (_i: any, c: any) =>
    c.storage.sql.exec('SELECT clientAddress FROM Subscriptions WHERE kind = ? AND clientAddress = ?', kind, clientAddress)
      .toArray());
}

/** Commit through the door and return the result. */
async function commit(client: NebulaClientTest, host: Host, ops: Record<string, any>): Promise<TransactionResult> {
  return await client.lmz.callAsync(host.binding, host.scope,
    (client.ctn() as any).resources.transaction(host.version, ops)) as TransactionResult;
}

/** The mesh-callable members a host class declares itself, found the way the entry rule finds them. */
function meshSurface(ctor: { prototype: object }): string[] {
  const out: string[] = [];
  for (const name of Object.getOwnPropertyNames(ctor.prototype)) {
    if (name === 'constructor') continue;
    const d = Object.getOwnPropertyDescriptor(ctor.prototype, name)!;
    const fn = d.get ?? d.value;
    if (typeof fn === 'function' && isMeshCallable(fn)) out.push(name);
  }
  return out.sort();
}

describe('each host has one door, and the per-op entries are gone', () => {
  it.each(HOSTS)('$name: `transaction` is refused as ABSENT, and the same caller\'s `resources.transaction` commits', async ({ make }) => {
    const host = await make();
    const client = await host.client();
    // Matched on the entry rule's ABSENT message — a passage refusal, or "not mesh-callable", would
    // mean the entry survived in some form.
    const absent = await refusal(client.lmz.callAsync(host.binding, host.scope,
      (client.ctn() as any).transaction(host.version, { [uuid()]: host.createOp() })));
    expect(absent).toMatch(/No member named 'transaction' exists on this node/);
    // Positive control: the same caller, the same op, through the door.
    const result = await commit(client, host, { [uuid()]: host.createOp() });
    expect(result.ok).toBe(true);
    client[Symbol.dispose]();
  });

  it('each host\'s own @mesh surface is exactly its inventory — the door, and what is not a resource op', () => {
    // A getter carries `@mesh()` on its `get` function, which a `descriptor.value` walk misses — so
    // `resources` appearing here is the proof the walk reads getters. The two lists differ, so
    // neither is written as one: the Galaxy's source entries and ontology read are its own. No
    // reaper is left on either host; they answer through `resourcesResults`. `resetToClaimed` is
    // the test target's reset of a kept app, refused wherever `GALAXY_RESET` is not "on".
    expect(meshSurface(Galaxy)).toEqual([
      'buildNow', 'getCurrentOntology', 'keepAttachment', 'readAttachment', 'readCast', 'readSource', 'resetToClaimed', 'resources', 'writeSource',
    ]);
    expect(meshSurface(Star)).toEqual(['chats', 'resources']);
    expect(meshSurface(Universe)).toEqual(['resources']);
  });

  // Mutation: hand back the plane beside `open`, and the list gains it.
  it('a Star\'s `chats` hands back `open` alone', async () => {
    const names = await (runInDurableObject as any)((env as any).STAR.getByName(`rd-${uuid().slice(0, 8)}.app.dev`),
      (star: any) => Object.getOwnPropertyNames(star.chats));
    expect(names).toEqual(['open']);
  });

  it.each(HOSTS)('$name: `requests` exposes exactly its members, and none of them leads back to the plane', async ({ make }) => {
    const host = await make();
    const { names, toPlane } = await surfaceOf(host, 'resources');
    // Equality, not a subset: no member beyond the row is what the check exists for.
    expect(names).toEqual([
      'files', 'installOntologyVersion', 'invite', 'orgTree', 'queryCurrent', 'queryDeleted', 'queryLatest', 'querySnapshots',
      'read', 'resetDevData', 'subscribeCurrentSubscribers', 'sync', 'transaction', 'unsubscribeCurrentSubscribers',
    ]);
    expect(toPlane).toEqual([]);
  });
});

/**
 * The member names a host's surface object exposes — its own names AND every prototype above them,
 * stopping BEFORE Object.prototype and skipping `constructor` — and which of them resolve to the
 * plane. Own names alone read nothing on a class instance holding a `#` field, and including
 * Object.prototype would make equality fail on correct code.
 */
async function surfaceOf(host: Host, getter: 'resources' | 'resourcesResults'): Promise<{ names: string[]; toPlane: string[] }> {
  const stub = (env as any)[host.binding].getByName(host.scope);
  return (runInDurableObject as any)(stub, (inst: any) => {
    const surface = inst[getter];
    const seen = new Set<string>();
    for (let o = surface; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
      for (const n of Object.getOwnPropertyNames(o)) if (n !== 'constructor') seen.add(n);
    }
    const all = [...seen].sort();
    return { names: all, toPlane: all.filter((n) => surface[n] instanceof Resources) };
  });
}

describe('the response leg reaches `results`, and the wire does not', () => {
  const REAPERS = ['onPushResult'];

  it.each([{ name: 'Star', ctor: Star }, { name: 'Galaxy', ctor: Galaxy }, { name: 'Universe', ctor: Universe }])('$name: `resourcesResults` is an UNDECORATED getter, read as the entry rule looks for `@mesh()`', ({ ctor }) => {
    const d = Object.getOwnPropertyDescriptor(ctor.prototype, 'resourcesResults');
    // Positive control: it exists, and as a getter — or the absence below would prove nothing.
    expect(d).toBeDefined();
    expect(typeof d!.get).toBe('function');
    expect(d!.value).toBeUndefined();
    // `getMeshGuard` cannot say this: it reads falsy for a bare `@mesh()` and no `@mesh()` alike.
    expect(isMeshCallable((d!.get ?? d!.value) as (...a: unknown[]) => unknown)).toBe(false);
  });

  it.each([{ name: 'Star', ctor: Star }, { name: 'Galaxy', ctor: Galaxy }, { name: 'Universe', ctor: Universe }])('$name: no reaper and no forward is left on the host', ({ ctor }) => {
    // Undecorated members fall out of every `@mesh()` inventory, so each is asserted absent by name —
    // anywhere on the chain, which is where dispatch would find it.
    for (const name of [...REAPERS, 'onInviteResult', 'onOntologyPulled', 'onPushUndelivered']) {
      expect(name in ctor.prototype, name).toBe(false);
    }
  });

  it.each(HOSTS)('$name: `results` exposes exactly its members, and none of them leads back to the plane', async ({ make }) => {
    const host = await make();
    const { names, toPlane } = await surfaceOf(host, 'resourcesResults');
    expect(names).toEqual(['onInviteResult', 'onOntologyPulled', 'onPushUndelivered', ...REAPERS].sort());
    expect(toPlane).toEqual([]);
  });

  it.each(HOSTS)('$name: the reaper named on the host itself is refused as ABSENT, and `resourcesResults` as not mesh-callable, while the same caller\'s `resources` still works', async ({ make }) => {
    const host = await make();
    const client = await host.client();
    const err = Object.assign(new Error('gone'), { name: 'ClientDisconnectedError' });
    const absent = await refusal(client.lmz.callAsync(host.binding, host.scope,
      (client.ctn() as any).onPushResult(err)));
    expect(absent).toMatch(/No member named 'onPushResult' exists on this node/);
    const undecorated = await refusal(client.lmz.callAsync(host.binding, host.scope,
      (client.ctn() as any).resourcesResults.onOntologyPulled(null)));
    expect(undecorated).toMatch(/Member 'resourcesResults' is not mesh-callable/);
    // The positive control: the same caller reaches the door.
    expect((await commit(client, host, { [uuid()]: host.createOp() })).ok).toBe(true);
    client[Symbol.dispose]();
  });
});

/**
 * The Universe composes the plane, so its door is the plane's door whole: each member checks itself
 * there as at any host. An account's admin on the account's page is the caller, since that page's
 * own mesh node is the Universe.
 */
describe('the Universe\'s door is the plane\'s whole, and each member checks itself there', () => {
  async function accountAdmin() {
    const universe = `door-${uuid().slice(0, 8)}`;
    const { client } = await universeAdminClient(
      NebulaClientTest, new Browser(), universe, universe, 'admin@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION,
    );
    const door = () => client.ctn<Universe>().resources;
    return { universe, client, door };
  }

  // The plane's own refusals, by message: a wipe is a `.dev` Star's alone, and the chat source the
  // Universe hands the plane names no installer. The control is the same caller's door answering.
  it('refuses `resetDevData` and a Client\'s `installOntologyVersion` by message, while the same caller reads through the door', async () => {
    const { universe, client, door } = await accountAdmin();
    expect(await refusal(client.lmz.callAsync('UNIVERSE', universe, door().resetDevData())))
      .toBe('A wipe is only permitted on the .dev sandbox Star');
    expect(await refusal(client.lmz.callAsync('UNIVERSE', universe, door().installOntologyVersion({ version: 'v-mine', types: 'interface Mine { a: string }' } as never))))
      .toBe('only the installer this host names may hand it an ontology version');
    const about = await client.lmz.callAsync('UNIVERSE', universe, door().read(CHAT_MESSAGE_ONTOLOGY_VERSION, ABOUT_ID)) as { meta: { typeName: string } } | null;
    expect(about?.meta.typeName).toBe('_About');
    client[Symbol.dispose]();
  });

  // An account's admin invites at a node of the account's tree. The invitee becomes a member of the
  // account with no dominion, and holds the grant the invite named. Mutation: skip the grant the
  // invite's answer writes, and the tree never holds `write` at the about node.
  it('`invite` makes a member of the account who holds no dominion, and holds the grant it named', async () => {
    const { universe, client, door } = await accountAdmin();
    const invitee = `uni-${uuid().slice(0, 8)}@example.com`;
    const ack = await client.lmz.callAsync('UNIVERSE', universe,
      door().invite(CHAT_MESSAGE_ONTOLOGY_VERSION, [{ email: invitee, grants: [{ nodeId: ABOUT_NODE_ID, permission: 'write' }] }]));
    expect(ack).toEqual({ accepted: 1, errors: [] });
    await vi.waitFor(async () => {
      const tree = await client.lmz.callAsync('UNIVERSE', universe, door().orgTree(CHAT_MESSAGE_ONTOLOGY_VERSION).getState()) as OrgNodes;
      expect(Object.values(tree[ABOUT_NODE_ID]!.value.grants).map((grant) => grant.permission)).toContain('write');
    }, { timeout: 10000 });

    const member = await createInvitedClient(NebulaClientTest, new Browser(), universe, universe, invitee, CHAT_MESSAGE_ONTOLOGY_VERSION);
    expect(member.payload.access.scopeAdmin).toBeUndefined();
    const current = await member.client.lmz.callAsync('UNIVERSE', universe,
      member.client.ctn<Universe>().resources.read(CHAT_MESSAGE_ONTOLOGY_VERSION, ABOUT_ID)) as { meta: { validFrom: string } };
    const update = await member.client.lmz.callAsync('UNIVERSE', universe, member.client.ctn<Universe>().resources.transaction(
      CHAT_MESSAGE_ONTOLOGY_VERSION, { [ABOUT_ID]: { op: 'update', ifUnchangedSince: current.meta.validFrom, value: { name: 'Acme' } } },
    )) as TransactionResult;
    expect(update.ok).toBe(true);
    member.client[Symbol.dispose](); client[Symbol.dispose]();
  });
});

describe('the door derives the caller\'s own address — a trailing one is ignored', () => {
  it.each(HOSTS)('$name: a batch or an unsubscribe with another client\'s id appended drops only the caller\'s own rows', async ({ make }) => {
    const host = await make();
    const a = await host.client();
    const b = await host.client();
    const rid = uuid();
    await commit(a, host, { [rid]: host.createOp() });
    const hash = storedHashOf('current', host.query);

    // A and B each hold a resource, query and roster row, through the public API. The handles are
    // never disposed: disposing would unsubscribe for real.
    for (const c of [a, b]) {
      await c.resources.subscribe(host.resourceType, rid).snapshot;
      await c.resources.subscribeCurrent(host.query).ready;
      await c.subscribeCurrentSubscribers(host.query).ready;
    }
    const idA = addressOfClient(a);
    const idB = addressOfClient(b);
    for (const kind of ['resource', 'query', 'roster']) {
      expect(await rowsOf(host, kind, idA)).toHaveLength(1);
      expect(await rowsOf(host, kind, idB)).toHaveLength(1);
    }

    // A appends B's id to a batch that names nothing, which drops every resource and query row the
    // caller holds, and to the roster's unsubscribe. `execute.ts` passes apply arguments straight
    // through, so the id does arrive; the door must not honour it.
    const door = () => (a.ctn() as any).resources;
    await a.lmz.callAsync(host.binding, host.scope, door().sync(host.version, { subscriptions: [] }, idB));
    await a.lmz.callAsync(host.binding, host.scope, door().unsubscribeCurrentSubscribers(hash, idB));

    for (const kind of ['resource', 'query', 'roster']) {
      expect(await rowsOf(host, kind, idB)).toHaveLength(1); // B's rows survive
      expect(await rowsOf(host, kind, idA)).toHaveLength(0); // A's go
    }
    a[Symbol.dispose](); b[Symbol.dispose]();
  });

  it.each(HOSTS)('$name: a batch or a roster subscribe with another client\'s id and an undeclared binding appended stores the caller\'s own address', async ({ make }) => {
    const host = await make();
    const a = await host.client();
    const b = await host.client();
    const c = await host.client();
    const bystander = await host.client();
    const rid = uuid();
    const created = await commit(a, host, { [rid]: host.createOp() }) as { ok: true; validFrom: string };
    using heard = bystander.resources.subscribe(host.resourceType, rid);
    await heard.snapshot;

    const idA = addressOfClient(a);
    const idB = addressOfClient(b);
    const forged = [idB, 'NO_SUCH_BINDING'];
    const door = () => (a.ctn() as any).resources;
    // A batch naming the resource and the query writes their rows, and its page carries the
    // resource, so A has it here.
    const page = await a.lmz.callAsync(host.binding, host.scope, door().sync(host.version,
      { subscriptions: [{ resourceId: rid }, { query: storedFormOf('current', host.query) }] }, ...forged)) as SyncPage;
    expect(page.resources[rid]).toMatchObject({ snapshot: { meta: expect.anything() } });
    await a.lmz.callAsync(host.binding, host.scope, door().subscribeCurrentSubscribers(host.version, host.query, ...forged));

    // Every kind's row carries the address A's server-side half stamped — never the forged one.
    for (const kind of ['resource', 'query', 'roster']) {
      expect(await rowsOf(host, kind, idA)).toEqual([{ clientAddress: idA }]);
      expect(await rowsOf(host, kind, idB)).toEqual([]);
    }
    // A's roster arrives, which is the barrier for B's silence.
    await vi.waitFor(() => expect(a.querySubscribersUpdateCount).toBeGreaterThan(0));
    expect(b.resourceUpdateCount).toBe(0);
    expect(b.pushes).toEqual([]);
    expect(b.querySubscribersUpdateCount).toBe(0);

    // A third client's next commit resolves `ok` — a stored unroutable binding would have failed it
    // in the fan-out after the write landed — and the bystander hears it.
    const before = bystander.resourceUpdateCount;
    const next = await commit(c, host, { [rid]: host.updateOp(rid, created.validFrom) });
    expect(next.ok).toBe(true);
    await vi.waitFor(() => expect(bystander.resourceUpdateCount).toBeGreaterThan(before));
    for (const x of [a, b, c, bystander]) x[Symbol.dispose]();
  });

  it('a chain no client originated is refused, by message, and writes no row', async () => {
    const host = await starHost();
    // A DO-originated chain: the origin is a Galaxy, not a MeshClient. The claims pass the
    // Star's passage check, so the door's own refusal is what stops it.
    const claims = { aud: host.scope, sub: 'door-admin', profileId: 'p-door-admin', access: { authScope: host.scope, scopeAdmin: true } };
    const stub = (env as any).STAR.getByName(host.scope);
    await stub.__executeOperation({
      version: 1,
      chain: preprocess([
        { type: 'get', key: 'resources' }, { type: 'get', key: 'subscribeCurrentSubscribers' }, { type: 'apply', args: [host.version, host.query] },
      ]),
      callContext: {
        callChain: [{ type: 'LumenizeDO', bindingName: 'GALAXY', instanceName: host.scope.split('.').slice(0, 2).join('.') }],
        originAuth: { sub: 'door-admin', claims },
      },
      metadata: { callee: { type: 'LumenizeDO', bindingName: 'STAR', instanceName: host.scope } },
    });
    await vi.waitFor(() => expect(sink.some((e) => String(e.data?.error)
      .includes('Resources requests need a client origin: callChain[0] must be a LumenizeClient'))).toBe(true));
    const rows = await (runInDurableObject as any)(stub, (_i: any, c: any) =>
      c.storage.sql.exec(`SELECT COUNT(*) AS n FROM Subscriptions WHERE kind = 'roster'`).toArray()[0].n);
    expect(rows).toBe(0);
  });

  it('a relayed chain stores its client origin\'s address, never the relaying node\'s binding', async () => {
    const host = await starHost();
    // A node relaying a client's call keeps the client first on the chain and itself last, which no
    // client's own call can build: its server-side half stamps the origin alone.
    const claims = { aud: host.scope, sub: 'door-admin', profileId: 'p-door-admin', access: { authScope: host.scope, scopeAdmin: true } };
    // A Client hosted by the Star, so its binding differs from the relaying Galaxy's.
    const client = { type: 'LumenizeClient', bindingName: 'STAR', instanceName: `${host.scope}/${uuid()}.tab1` };
    const galaxy = host.scope.split('.').slice(0, 2).join('.');
    const stub = (env as any).STAR.getByName(host.scope);
    // The subscriber holds no socket, so its first snapshot fails and the reaper reaps the row it
    // pushed to, logging that row's address: the row is read off that receipt, not the table, which
    // the reaper may already have emptied.
    const reaped: string[] = [];
    setDebugSink((e) => { if (e.message === 'update not delivered') reaped.push(e.data?.clientAddress as string); });
    try {
      expect(await stub.__executeOperation({
        version: 1,
        chain: preprocess([
          { type: 'get', key: 'resources' }, { type: 'get', key: 'subscribeCurrentSubscribers' }, { type: 'apply', args: [host.version, host.query] },
        ]),
        callContext: {
          callChain: [client, { type: 'LumenizeDO', bindingName: 'GALAXY', instanceName: galaxy }],
          originAuth: { sub: 'door-admin', claims },
        },
        metadata: { callee: { type: 'LumenizeDO', bindingName: 'STAR', instanceName: host.scope } },
      })).toEqual({ $ack: true });
      // Mutation: take the binding from `callChain.at(-1)` again, and the row names the Galaxy's.
      await vi.waitFor(() => expect(reaped).toEqual([`STAR/${client.instanceName}`]));
    } finally {
      clearDebugSink();
    }
  });
});

describe('the Galaxy tells a Star-tier caller with no grant `permission`, and a grant opens the same method', () => {
  it('a `.dev` admin with no chat-node grant is told `permission` as a RESOLVED result; `write` makes it `ok`', async () => {
    const scope = `door-${uuid().slice(0, 8)}.app`;
    const { client: owner, accessToken } = await universeAdminClient(
      StudioClientTest, new Browser(), scope, scope, 'admin@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION,
    );
    const posted = await owner.postUserMessage('something to read');
    // A Star-tier caller: the galaxy invite co-mints a `.dev` membership WITH `scopeAdmin`, whose
    // dominion stops at the `.dev` Star — so passage carries it up to the Galaxy and nothing more.
    const adminBrowser = new Browser();
    await createSubject(adminBrowser, scope, accessToken, 'tenant@example.com');
    const { client: tenant, payload } = await createInvitedClient(
      NebulaClientTest, new Browser(), `${scope}.dev`, `${scope}.dev`, 'tenant@example.com',
      CHAT_MESSAGE_ONTOLOGY_VERSION,
    );
    expect(payload.access.authScope).toBe(`${scope}.dev`); // the fixture is the Star-tier shape
    let rid = uuid();
    const txn = () => tenant.lmz.callAsync('GALAXY', scope, tenant.ctn<Galaxy>().resources.transaction(
      CHAT_MESSAGE_ONTOLOGY_VERSION, { [rid]: { op: 'create', typeName: 'Message', nodeId: MESSAGES_NODE_ID, value: { chat: DEFAULT_CHAT_ID, content: 'up' } } },
    )) as Promise<TransactionResult>;

    // RESOLVED, not rejected: a passage refusal would reject. The structured error names the tier
    // and the node — a boundary refusal carries neither.
    const denied = await txn();
    expect(denied).toEqual({ ok: false, errors: { [rid]: { type: 'permission', requiredTier: 'write', nodeId: MESSAGES_NODE_ID } } });
    // The message-matched limb uses `read`, which rejects with the DAG's own message.
    const readRefusal = await refusal(tenant.lmz.callAsync('GALAXY', scope,
      tenant.ctn<Galaxy>().resources.read(CHAT_MESSAGE_ONTOLOGY_VERSION, posted)));
    expect(readRefusal).toMatch(/read permission required on node/);

    await owner.lmz.callAsync('GALAXY', scope,
      owner.ctn<Galaxy>().resources.orgTree().setPermission(MESSAGES_NODE_ID, payload.sub, 'write'));
    rid = uuid();
    expect((await txn()).ok).toBe(true);
    owner[Symbol.dispose](); tenant[Symbol.dispose]();
  });
});
