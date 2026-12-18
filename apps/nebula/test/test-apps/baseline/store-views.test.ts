/**
 * A page's store reads its own mesh node and another through views of one bucket, on a real
 * Star and its Galaxy.
 *
 * The store is a structure in the page, fed by a real Client, so these need no running stack:
 * each reads what a running page does not show on demand, such as the identity of an entry
 * reached by two paths, a read made before the first token, how often a watcher fired, and a
 * write refused before anything was sent. `galaxy-tree-from-a-star` drives `store.at('galaxy')`
 * from a page on a running stack. A mounted component's `computed()` runs in
 * `test/frontend/store-views.test.ts`; here a `computed()` is read by an effect in an effect
 * scope, which Vue runs again outside that scope as it does a component's.
 *
 * Every login is a test-mode login (ADR-009 rung 2).
 */
import { describe, it, expect, vi } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { effect, effectScope, computed, ref } from '@vue/reactivity';
import { Browser } from '@lumenize/testing';
import { getOperationChain } from '@lumenize/mesh';
import { ABOUT_NODE_ID, ROOT_NODE_ID } from '@lumenize/resources';
import { createNebulaClient } from '@lumenize/resources/frontend';
import { CHAT_MESSAGE_ONTOLOGY_VERSION } from '@lumenize/nebula';
import { addressOfClient, foundAndLogin, ORIGIN, pageOf, universeAdminClient } from '../../test-helpers';
import { NebulaClientTest } from './index';

const VERSION = 'v1';
const TYPES = 'interface Todo { title: string }\ninterface Note { title: string }';
const uuid = () => crypto.randomUUID();
const GRACE_MS = 50;

/** One app: a Star with `Todo` and `Note` installed, its admin's client, and the Galaxy owner's on the Galaxy's host. */
async function app() {
  const galaxy = `sv-${uuid().slice(0, 8)}.app`;
  const star = `${galaxy}.tenant-a`;
  const admin = (await universeAdminClient(NebulaClientTest, new Browser(), star, star, 'admin@example.com', VERSION)).client;
  admin.callStarInstallOntology(star, { version: VERSION, types: TYPES });
  await vi.waitFor(() => expect(admin.callCompleted).toBe(true));
  expect(admin.lastError).toBeUndefined();
  const owner = (await universeAdminClient(NebulaClientTest, new Browser(), galaxy, galaxy, 'admin@example.com', CHAT_MESSAGE_ONTOLOGY_VERSION)).client;
  // The two roots share an id, so the Galaxy's is told apart by its label.
  await owner.orgTree.relabelNode(ROOT_NODE_ID, 'The Galaxy');
  return { galaxy, star, admin, owner, [Symbol.dispose]() { admin[Symbol.dispose](); owner[Symbol.dispose](); } };
}

/** A page on the Star's host, as a generated app builds it. Not awaited: `ready` is the caller's to wait on. */
async function page(star: string) {
  const browser = new Browser();
  await foundAndLogin(browser, star, 'admin@example.com', star);
  const ctx = browser.context(pageOf(star));
  return createNebulaClient({
    baseUrl: pageOf(star), platformOrigin: ORIGIN, ontologyVersion: VERSION, unsubscribeGraceMs: GRACE_MS,
    fetch: ctx.fetch, WebSocket: ctx.WebSocket, sessionStorage: ctx.sessionStorage, BroadcastChannel: ctx.BroadcastChannel,
    onShouldRefreshUI: () => {},
  });
}

async function createTodo(client: NebulaClientTest, title: string): Promise<string> {
  const id = uuid();
  await client.resources.transaction({ [id]: { op: 'create', typeName: 'Todo', nodeId: ROOT_NODE_ID, value: { title } } });
  return id;
}

/** The calls `client` sends from now on, each as its chain's member names, `resources.sync` say.
 *  A batch a message starts is one of them. */
function sentBy(client: { lmz: unknown }): string[] {
  const sent: string[] = [];
  const lmz = client.lmz as { callAsync: (...args: unknown[]) => unknown; call: (...args: unknown[]) => unknown };
  const { callAsync, call } = lmz;
  const named = (remote: unknown) => (getOperationChain(remote) ?? []).flatMap((op) => (op.type === 'get' ? [String(op.key)] : [])).join('.');
  lmz.callAsync = (...args) => { sent.push(named(args[2])); return callAsync.apply(lmz, args); };
  lmz.call = (...args) => { sent.push(named(args[2])); return call.apply(lmz, args); };
  return sent;
}

type AnyStore = { resources: Record<string, any>; at: (target: unknown) => Record<string, any> };

describe('another mesh node\'s view', () => {
  // MUTATIONS: have another mesh node's view skip `trackRead`, and the Galaxy's root never
  // arrives. Drop the index by type, and the page's own `_OrgNode` lists the Galaxy's node too.
  it('store.at(\'galaxy\') subscribes at the Galaxy and holds its root, the address reads the same entry, and the page\'s own root is the Star\'s', async () => {
    using a = await app();
    const p = await page(a.star);
    await p.ready;
    const store = p.store as AnyStore;
    const galaxyNode = uuid();
    await a.owner.orgTree.ensureNode(galaxyNode, ROOT_NODE_ID, 'sales', 'Sales');
    const scope = effectScope();
    scope.run(() => effect(() => {
      void store.at('galaxy')._OrgNode[ROOT_NODE_ID];
      void store.at('galaxy')._OrgNode[galaxyNode];
    }));
    await vi.waitFor(() => expect(store.at('galaxy')._OrgNode[ROOT_NODE_ID]?.value?.label).toBe('The Galaxy'));
    await vi.waitFor(() => expect(store.at('galaxy')._OrgNode[galaxyNode]?.value?.label).toBe('Sales'));
    expect(store.resources[`GALAXY/${a.galaxy}`]._OrgNode[ROOT_NODE_ID]).toBe(store.at('galaxy')._OrgNode[ROOT_NODE_ID]);
    expect(store.at({ bindingName: 'GALAXY', instanceName: a.galaxy })._OrgNode[ROOT_NODE_ID]).toBe(store.at('galaxy')._OrgNode[ROOT_NODE_ID]);
    // The page's own tree arrives by the factory's query, and is the Star's.
    await vi.waitFor(() => expect(store.resources._OrgNode[ROOT_NODE_ID]?.value?.label).toBe('Root'));
    expect(Object.keys(store.resources._OrgNode).sort()).toEqual([ROOT_NODE_ID, ABOUT_NODE_ID].sort());
    expect(Object.keys(store.at('galaxy')._OrgNode).sort()).toEqual([ROOT_NODE_ID, galaxyNode].sort());
    // The page's own tier and address are the page's own view.
    expect(store.at('star')._OrgNode[ROOT_NODE_ID]).toBe(store.resources._OrgNode[ROOT_NODE_ID]);
    expect(store.resources[`STAR/${a.star}`]._OrgNode[ROOT_NODE_ID]).toBe(store.resources._OrgNode[ROOT_NODE_ID]);
    scope.stop();
    await p.dispose();
  });

  // MUTATION: keep the check that matches `resources._OrgNode.…` alone, and the write lands as a local edit.
  it('a write to a node\'s label through store.at throws InvalidArgumentError, changes nothing and sends nothing', async () => {
    using a = await app();
    const p = await page(a.star);
    await p.ready;
    const store = p.store as AnyStore;
    const scope = effectScope();
    scope.run(() => effect(() => { void store.at('galaxy')._OrgNode[ROOT_NODE_ID]; }));
    await vi.waitFor(() => expect(store.at('galaxy')._OrgNode[ROOT_NODE_ID]?.value?.label).toBe('The Galaxy'));
    const sent = sentBy(p.client);
    let thrown: Error | undefined;
    try { store.at('galaxy')._OrgNode[ROOT_NODE_ID].value.label = 'x'; } catch (err) { thrown = err as Error; }
    expect(thrown?.name).toBe('InvalidArgumentError');
    expect(thrown?.message).toMatch(/read-only.*client\.orgTree/);
    expect(store.at('galaxy')._OrgNode[ROOT_NODE_ID].value.label).toBe('The Galaxy');
    // The barrier: a real relabel reaches the page, so a transaction sent would have by now. The
    // relabel's message starts the batch that brings it, which is all the page sends.
    await a.owner.orgTree.relabelNode(ROOT_NODE_ID, 'Relabelled');
    await vi.waitFor(() => expect(store.at('galaxy')._OrgNode[ROOT_NODE_ID].value.label).toBe('Relabelled'));
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.filter((names) => names !== 'resources.sync')).toEqual([]);
    scope.stop();
    await p.dispose();
  });

  // MUTATION: write `applyAbsent`'s `null` under the type and id alone, and the page's own node of that id turns `null`.
  it('an id the Galaxy does not hold reads undefined, then null, the page\'s own entry of that id stays, and a node made there replaces the null', async () => {
    using a = await app();
    const p = await page(a.star);
    await p.ready;
    const store = p.store as AnyStore;
    const id = uuid();
    await p.client.orgTree.ensureNode(id, ROOT_NODE_ID, 'mine', 'The Star\'s');
    await vi.waitFor(() => expect(store.resources._OrgNode[id]?.value?.label).toBe('The Star\'s'));
    const seen: unknown[] = [];
    const scope = effectScope();
    scope.run(() => effect(() => { const entry = store.at('galaxy')._OrgNode[id]; seen.push(entry === null ? null : entry?.value?.label); }));
    expect(seen).toEqual([undefined]);
    await vi.waitFor(() => expect(store.at('galaxy')._OrgNode[id]).toBeNull());
    expect(seen).toEqual([undefined, null]);
    expect(store.resources._OrgNode[id].value.label).toBe('The Star\'s');
    await a.owner.orgTree.ensureNode(id, ROOT_NODE_ID, 'theirs', 'The Galaxy\'s');
    await vi.waitFor(() => expect(store.at('galaxy')._OrgNode[id]?.value?.label).toBe('The Galaxy\'s'));
    expect(store.resources._OrgNode[id].value.label).toBe('The Star\'s');
    scope.stop();
    await p.dispose();
  });
});

describe('the page\'s own entries of one type', () => {
  // MUTATIONS: drop the index by type, and `Todo` lists the tree's nodes too. Have a type's view
  // answer a record of any type, and the `Todo` reads as a `Note`.
  it('Object.keys lists the page\'s own Todos and nothing else, gains an id when one arrives, and a read naming the wrong type files nothing', async () => {
    using a = await app();
    const p = await page(a.star);
    await p.ready;
    const store = p.store as AnyStore;
    const first = await createTodo(a.admin, 'first');
    const scope = effectScope();
    const selected = ref([first]);
    scope.run(() => effect(() => { for (const id of selected.value) void store.resources.Todo[id]; void store.at('galaxy')._OrgNode[ROOT_NODE_ID]; }));
    await vi.waitFor(() => expect(store.resources.Todo[first]?.value?.title).toBe('first'));
    await vi.waitFor(() => expect(store.at('galaxy')._OrgNode[ROOT_NODE_ID]?.value?.label).toBe('The Galaxy'));
    expect(Object.keys(store.resources.Todo)).toEqual([first]);
    const second = await createTodo(a.admin, 'second');
    selected.value = [first, second];
    await vi.waitFor(() => expect(Object.keys(store.resources.Todo).sort()).toEqual([first, second].sort()));

    // The id names one resource, a `Todo`, whatever type a read names.
    scope.run(() => effect(() => { void store.resources.Note[first]; }));
    // The barrier: a third Todo read after the wrong-type read has arrived.
    const third = await createTodo(a.admin, 'third');
    selected.value = [first, second, third];
    await vi.waitFor(() => expect(store.resources.Todo[third]?.value?.title).toBe('third'));
    expect(Object.keys(store.resources.Note)).toEqual([]);
    expect(store.resources.Note[first]).toBeUndefined();
    expect(store.resources.Todo[first].value.title).toBe('first');
    expect(Object.keys(store.resources.Todo).sort()).toEqual([first, second, third].sort());

    // An id whose first read names the wrong type. The barrier is a Todo read after it.
    const fourth = await createTodo(a.admin, 'fourth');
    scope.run(() => effect(() => { void store.resources.Note[fourth]; }));
    const fifth = await createTodo(a.admin, 'fifth');
    selected.value = [first, second, third, fifth];
    await vi.waitFor(() => expect(store.resources.Todo[fifth]?.value?.title).toBe('fifth'));
    // The Star refuses the read with `InvalidArgumentError`, so nothing is filed for the id at all.
    expect(Object.keys(store.resources.Note)).toEqual([]);
    expect(store.resources.Note[fourth]).toBeUndefined();
    expect(Object.keys(store.resources.Todo)).not.toContain(fourth);
    scope.stop();
    await p.dispose();
  });
});

describe('an id read under a wrong type name and under its own', () => {
  // MUTATIONS: keep the refused subscription held, and neither Todo arrives. Ask again only for a
  // reader that comes later, and the Todo read in the same task never arrives. Let go of a
  // subscription on any refusal's name but the bad argument's, and the same. Forget a refused
  // name where the registry marks it, and the `Note` read asks again each time its effect runs.
  it('the read under its own type arrives, whether it is made in the same task or after the refusal', async () => {
    using a = await app();
    const p = await page(a.star);
    await p.ready;
    const store = p.store as AnyStore;
    const [together, later] = [await createTodo(a.admin, 'together'), await createTodo(a.admin, 'later')];
    const asks: string[] = [];
    const resources = p.client.resources as unknown as { subscribe: (type: string, id: string) => unknown };
    const subscribe = resources.subscribe;
    resources.subscribe = (type, id) => { asks.push(`${type} ${id}`); return subscribe.call(resources, type, id); };
    const scope = effectScope();
    // The wrong name is read first, so its subscribe is the one the registry holds.
    scope.run(() => effect(() => { void store.resources.Note[together]; void store.resources.Note[later]; }));
    scope.run(() => effect(() => { void store.resources.Todo[together]; }));
    await vi.waitFor(() => expect(store.resources.Todo[together]?.value?.title).toBe('together'));
    // By now the Star has refused `later` under `Note` as well: both subscribes left in one task.
    scope.run(() => effect(() => { void store.resources.Todo[later]; }));
    await vi.waitFor(() => expect(store.resources.Todo[later]?.value?.title).toBe('later'));
    expect(Object.keys(store.resources.Note)).toEqual([]);
    // The subscription asked again under `Todo` is live: a later write arrives.
    await a.admin.resources.transaction({ [together]: { op: 'update', typeName: 'Todo', ifUnchangedSince: store.resources.Todo[together].meta.validFrom, value: { title: 'renamed' } } });
    await vi.waitFor(() => expect(store.resources.Todo[together]?.value?.title).toBe('renamed'));
    // Each name was asked under once for each id, however often the effects ran.
    expect(asks.sort()).toEqual([`Note ${together}`, `Note ${later}`, `Todo ${together}`, `Todo ${later}`].sort());
    scope.stop();
    await p.dispose();
  });
});

describe('a computed() that switches from a held id to an unseen one', () => {
  // MUTATION: have another mesh node's view skip `trackRead`, and the Galaxy's node never arrives.
  it('subscribes the new id at the page\'s own mesh node and at the Galaxy, and stopping the scope releases each', async () => {
    using a = await app();
    const p = await page(a.star);
    await p.ready;
    const store = p.store as AnyStore;
    const [todoA, todoB] = [await createTodo(a.admin, 'a'), await createTodo(a.admin, 'b')];
    const nodeB = uuid();
    await a.owner.orgTree.ensureNode(nodeB, ROOT_NODE_ID, 'b', 'B');
    const todoId = ref(todoA);
    const nodeId = ref(ROOT_NODE_ID);
    const scope = effectScope();
    const shown: unknown[] = [];
    scope.run(() => {
      const todo = computed(() => store.resources.Todo[todoId.value]);
      const node = computed(() => store.at('galaxy')._OrgNode[nodeId.value]);
      effect(() => { shown.push([todo.value?.value?.title, node.value?.value?.label]); });
    });
    await vi.waitFor(() => expect(shown.at(-1)).toEqual(['a', 'The Galaxy']));
    todoId.value = todoB;
    nodeId.value = nodeB;
    await vi.waitFor(() => expect(shown.at(-1)).toEqual(['b', 'B']));
    const atGalaxy = p.client.at('galaxy');
    expect([p.client.isSubscribed('Todo', todoB), atGalaxy.isSubscribed('_OrgNode', nodeB)]).toEqual([true, true]);
    scope.stop();
    await vi.waitFor(() => expect([
      p.client.isSubscribed('Todo', todoA), p.client.isSubscribed('Todo', todoB),
      atGalaxy.isSubscribed('_OrgNode', ROOT_NODE_ID), atGalaxy.isSubscribed('_OrgNode', nodeB),
    ]).toEqual([false, false, false, false]));
    await p.dispose();
  });
});

describe('a watcher that reads before the first token', () => {
  // MUTATION: resolve the tier once, outside the reactive read, and the watcher stays empty.
  it('sees nothing of the Galaxy and does not throw, then sees its root with no second read written here', async () => {
    using a = await app();
    const p = await page(a.star);
    const store = p.store as AnyStore;
    const seen: unknown[] = [];
    const scope = effectScope();
    scope.run(() => effect(() => { seen.push(store.at('galaxy')._OrgNode[ROOT_NODE_ID]?.value?.label); }));
    expect(seen).toEqual([undefined]);
    await vi.waitFor(() => expect(seen.at(-1)).toBe('The Galaxy'));
    scope.stop();
    await p.dispose();
  });

  // MUTATION: have the page's own view read the page's address, and the watcher runs again when
  // it arrives, on no value.
  it('bound to store.resources.Todo[id] fires once on the entry\'s first value, and the entry is filed once', async () => {
    using a = await app();
    const id = await createTodo(a.admin, 'early');
    const p = await page(a.star);
    const store = p.store as AnyStore;
    const seen: unknown[] = [];
    const scope = effectScope();
    scope.run(() => effect(() => { seen.push(store.resources.Todo[id]); }));
    expect(seen).toEqual([undefined]);
    await p.ready;
    await vi.waitFor(() => expect(store.resources.Todo[id]?.value?.title).toBe('early'));
    expect(seen).toEqual([undefined, store.resources.Todo[id]]);
    expect(Object.keys(store.resources.Todo)).toEqual([id]);
    // The entry sits in the page's own slot, and its address names that same entry.
    expect(store.resources[`STAR/${a.star}`].Todo[id]).toBe(store.resources.Todo[id]);
    expect(Object.keys(store.resources).sort()).toEqual(['Todo', '_OrgNode']);
    scope.stop();
    await p.dispose();
  });
});

describe('a connection that keeps dropping, at two mesh nodes', () => {
  /** Close a client's socket from inside its host node, as the network would. */
  async function closeFromHost(client: { claims: { aud?: string } | null; lmz: { instanceName: string } }): Promise<void> {
    const [binding, scope] = addressOfClient(client).split('/');
    await (runInDurableObject as any)((env as any)[binding!].getByName(scope), (_i: unknown, ctx: DurableObjectState) => {
      for (const ws of ctx.getWebSockets(`${scope}/${client.lmz.instanceName}`)) ws.close(4000, 'closed by the test');
    });
  }

  // A page holds lists at its own Star and at its Galaxy, so each new connection starts a batch at
  // both. The test holds every call to a mesh node it names, so that node's batch is still running
  // at the next drop. No running stack holds one mesh node's batch across drops while another's
  // takes its step, which is why this is in-lane.
  // MUTATIONS: add the mesh nodes' counts, and the store shows 2 at the first drop. Take the
  // Client's own mesh node's count alone, and the store falls to 0 once the Star takes its step.
  it('shows the most batches in a row cut off at any one of them', async () => {
    using a = await app();
    const p = await page(a.star);
    await p.ready;
    const { client } = p;
    const { store } = p;
    await client.at('galaxy').orgTree.open();
    const held: Record<string, boolean> = { GALAXY: true, STAR: true };
    const reached: Record<string, number> = { GALAXY: 0, STAR: 0 };
    const original = client.lmz.callAsync.bind(client.lmz);
    vi.spyOn(client.lmz, 'callAsync').mockImplementation(((binding: string, ...rest: unknown[]) => {
      if (!held[binding]) return (original as (...args: unknown[]) => Promise<unknown>)(binding, ...rest);
      reached[binding]!++;
      return new Promise(() => { /* never sent, so its batch is running at the next drop */ });
    }) as unknown as typeof original);
    const sent = { ...reached };
    const nextBatchAt = (...bindings: string[]) => vi.waitFor(() => {
      for (const b of bindings) expect(reached[b], `a batch at the ${b} on the new connection`).toBeGreaterThan(sent[b]!);
      Object.assign(sent, reached);
    }, { timeout: 5_000 });

    // No batch runs at the first drop, so nothing is cut off.
    await closeFromHost(client);
    for (const n of [1, 2, 3]) {
      await nextBatchAt('GALAXY', 'STAR');
      await closeFromHost(client);
      await vi.waitFor(() => expect(store.lmz.connection.batchesCutOff, 'the store must show the count at either mesh node').toBe(n));
    }
    expect(store.lmz.toasts).toHaveLength(1);

    // The Star takes its step on the next connection while the Galaxy's batch stays held. A write
    // waits for the Star's batch to end, so its commit says the step was taken.
    held.STAR = false;
    await nextBatchAt('GALAXY');
    const id = uuid();
    await client.resources.transaction({ [id]: { op: 'create', typeName: 'Todo', nodeId: ROOT_NODE_ID, value: { title: 't' } } });
    expect(store.lmz.connection.batchesCutOff, 'the Galaxy\'s count must hold the store up after the Star\'s step').toBe(3);
    expect(store.lmz.toasts).toHaveLength(1);

    // The Galaxy takes its step too, and the count is back at zero.
    held.GALAXY = false;
    await closeFromHost(client);
    await vi.waitFor(() => expect(store.lmz.connection.batchesCutOff, 'both steps must bring the count back to zero').toBe(0), { timeout: 5_000 });
    expect(store.lmz.toasts).toEqual([]);
    client[Symbol.dispose]();
  });
});
