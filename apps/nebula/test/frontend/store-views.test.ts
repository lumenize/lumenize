/**
 * The store keeps one bucket, and an app reads it through views: `store.resources.Todo`, another
 * mesh node's `store.resources['GALAXY/acme.crm']`, and `store.at(…)`.
 *
 * `baseline/store-views.test.ts` drives the same views on a real Client. What runs here needs no
 * running system, and each test says why: a path is a string the factory builds, a log is one it
 * writes, a type error is the compiler's, and a mounted component's `computed()` is run again by
 * Vue's scheduler where no scope is active, which only a real Vue in a DOM arranges.
 */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
// @ts-expect-error lodash ships no types. It is in the tree as another package's dependency.
import lodashToPath from 'lodash/toPath.js';
import { setDebugSink, clearDebugSink } from '@lumenize/debug';
import { ABOUT_ID, ABOUT_NODE_ID, ROOT_NODE_ID } from '../../../../packages/resources/src/org-ops';
import { createNebulaStore } from '../../../../packages/resources/src/frontend/create-nebula-client';
import type { NebulaStore } from '../../../../packages/resources/src/frontend/types';
import { MockClient } from './mock-client';
import { setupVueStore, loadVue } from './vue-harness';

const toPath = lodashToPath as (path: string) => string[];
const GALAXY = { bindingName: 'GALAXY', instanceName: 'acme.crm' };
const STAR = { bindingName: 'STAR', instanceName: 'acme.crm.tenant1' };
const node = (label: string) => ({
  value: { slug: 'root', label, parents: [], grants: {} },
  meta: { validFrom: '2026-12-04T09:00:00.000Z', nodeId: ROOT_NODE_ID, typeName: '_OrgNode' },
}) as never;

/** A store on a page at `own`, connected, so its own address is known. */
function pageAt(own: { bindingName: string; instanceName: string }) {
  const client = new MockClient({ quietMs: 0 });
  client.ownAddress = own;
  const { store, use } = createNebulaStore(client, {});
  client.simulateConnectionState('connected');
  const paths: string[] = [];
  use(({ path }) => { paths.push(path); return undefined; });
  return { client, store, paths };
}

describe('the path a middleware receives', () => {
  // MUTATION: leave a dotted segment unquoted, and `toPath` splits `acme.crm` in two.
  it('quotes the address of another mesh node\'s entry, and `toPath` gives it back whole', () => {
    const { client, store, paths } = pageAt(STAR);
    client.simulateFanoutAt(GALAXY, '_OrgNode', ROOT_NODE_ID, node('Root'));
    paths.length = 0;
    // A push replaces the entry's `value` whole, so that is where its path ends.
    client.simulateFanoutAt(GALAXY, '_OrgNode', ROOT_NODE_ID, node('Sales'));
    expect(paths).toEqual([`resources["GALAXY/acme.crm"]._OrgNode.${ROOT_NODE_ID}.value`]);
    expect(toPath(paths[0])).toEqual(['resources', 'GALAXY/acme.crm', '_OrgNode', ROOT_NODE_ID, 'value']);
    expect(store.at('galaxy')._OrgNode[ROOT_NODE_ID].value.label).toBe('Sales');
  });

  it('quotes a resource id that holds a dot, and leaves the page\'s own address out', () => {
    const { client, paths } = pageAt(STAR);
    client.simulateFanout('Todo', 'list.1', { value: { title: 'a' }, meta: { validFrom: 'v1', nodeId: ROOT_NODE_ID, typeName: 'Todo' } } as never);
    expect(paths[0]).toBe('resources.Todo["list.1"]');
    expect(toPath(paths[0])).toEqual(['resources', 'Todo', 'list.1']);
  });
});

describe('an entry\'s type', () => {
  // Only a mock sends this push: a mesh node refuses a subscribe that names the wrong type for an
  // id, so no host sends a snapshot under a type other than the one it stamps.
  // MUTATION: file an entry under the type the caller named, and the resource is listed as a `Note`.
  it('is the one its snapshot stamps, so a push named for another type files the resource once', () => {
    const { client, store } = pageAt(STAR);
    const todo = { value: { title: 'a' }, meta: { validFrom: 'v1', nodeId: ROOT_NODE_ID, typeName: 'Todo' } } as never;
    client.simulateFanout('Note', 'r1', todo);
    expect(Object.keys(store.resources.Todo)).toEqual(['r1']);
    expect(Object.keys(store.resources.Note)).toEqual([]);
    expect(store.resources.Note.r1).toBeUndefined();
    expect(store.resources.Todo.r1.value.title).toBe('a');
  });
});

describe('store.at for a tier the page\'s scope lacks', () => {
  const entries: Array<{ message: string; level: string; data?: Record<string, unknown> }> = [];
  beforeEach(() => { entries.length = 0; setDebugSink((entry) => { entries.push(entry as never); }); });
  afterEach(() => clearDebugSink());

  // MUTATION: log at every read, and two reads log twice.
  it('is an empty view, and the InvalidArgumentError is logged once at warn across two reads', () => {
    const { store } = pageAt(GALAXY);
    expect(store.at('star')._OrgNode[ROOT_NODE_ID]).toBeUndefined();
    expect(Object.keys(store.at('star')._OrgNode)).toEqual([]);
    const logged = entries.filter((e) => e.message.startsWith('store.at names a mesh node'));
    expect(logged).toHaveLength(1);
    expect(logged[0].level).toBe('warn');
    expect((logged[0].data?.error as Error).name).toBe('InvalidArgumentError');
    // The positive control: a tier the scope has logs nothing, and reads as a view.
    expect(Object.keys(store.at('universe'))).toEqual([]);
    expect(entries.filter((e) => e.message.startsWith('store.at names a mesh node'))).toHaveLength(1);
  });
});

describe('a platform type no Client writes is read-only above an entry too', () => {
  // The middleware's check sits in the page, so a refusal here sends nothing by construction;
  // what these read is that the entries are still held, which a wiped slice would not show.
  // MUTATIONS: check the type only once an id is named, and the replace wipes the tree. Drop the
  // delete's check, and the root is gone. Drop `store.at`'s `set` trap, and the assignment is silent.
  it('replacing the type\'s map, deleting an entry and assigning through store.at each throw, and the entries stay', () => {
    const { client, store } = pageAt(STAR);
    client.simulateFanout('_OrgNode', ROOT_NODE_ID, node('Own root'));
    client.simulateFanoutAt(GALAXY, '_OrgNode', ROOT_NODE_ID, node('App root'));
    const refusal = /store\.resources\._OrgNode is read-only/;
    expect(() => { store.resources._OrgNode = {}; }).toThrow(refusal);
    expect(() => { delete store.resources._OrgNode[ROOT_NODE_ID]; }).toThrow(refusal);
    expect(() => { store.at('galaxy')._OrgNode = {} as never; }).toThrow(refusal);
    expect(() => { delete store.at('galaxy')._OrgNode[ROOT_NODE_ID]; }).toThrow(refusal);
    expect(() => { store.resources['GALAXY/acme.crm']._OrgNode = {} as never; }).toThrow(refusal);
    expect(() => { (store.resources as Record<string, unknown>)['GALAXY/acme.crm'] = {}; }).toThrow(/GALAXY\/acme\.crm'\] holds another mesh node's platform types and is never assigned whole/);
    try { store.resources._OrgNode = {}; } catch (e) { expect((e as Error).name).toBe('InvalidArgumentError'); }
    expect(store.resources._OrgNode[ROOT_NODE_ID].value.label).toBe('Own root');
    expect(store.at('galaxy')._OrgNode[ROOT_NODE_ID].value.label).toBe('App root');
    // The control: an app's type is replaced and deleted as before.
    client.simulateFanout('Todo', 't1', { value: { title: 'a' }, meta: { validFrom: 'v1', nodeId: ROOT_NODE_ID, typeName: 'Todo' } } as never);
    delete store.resources.Todo.t1;
    expect(Object.keys(store.resources.Todo)).toEqual([]);
    // And the server's own push still replaces a node.
    client.simulateFanoutAt(GALAXY, '_OrgNode', ROOT_NODE_ID, node('Renamed'));
    expect(store.at('galaxy')._OrgNode[ROOT_NODE_ID].value.label).toBe('Renamed');
  });
});

describe('a page writes an `_About` only beneath an entry\'s value', () => {
  const about = (name: string) => ({
    value: { name },
    meta: { validFrom: '2026-12-06T09:00:00.000Z', nodeId: ABOUT_NODE_ID, typeName: '_About' },
  }) as never;
  const refusal = /store\.resources\._About takes only a write beneath an entry's value/;

  // The factory's check runs in the page and sends nothing when it throws, so each site is read
  // here with no running system. The door's refusal of the same ops is
  // `packages/resources/test/org-tree.test.ts`.
  // MUTATION: keep the refusal for every `_` type in the middleware, and the field write throws.
  it('a write to a field is sent as a write, at the page\'s own mesh node and at another', async () => {
    const { client, store } = pageAt(STAR);
    client.simulateFanout('_About', ABOUT_ID, about('Acme'));
    client.simulateFanoutAt(GALAXY, '_About', ABOUT_ID, about('Customer Tracker'));
    store.resources._About[ABOUT_ID].value.name = 'Acme Inc';
    store.at('galaxy')._About[ABOUT_ID].value.description = 'Who our customers are';
    expect(client.writesAt).toEqual([{ rt: '_About', rid: ABOUT_ID, node: 'GALAXY/acme.crm' }]);
    await vi.waitFor(() => expect(client.txns).toMatchObject([{ rt: '_About', rid: ABOUT_ID, value: { name: 'Acme Inc' } }]));
    expect(store.resources._About[ABOUT_ID].value.name).toBe('Acme Inc');
    expect(store.at('galaxy')._About[ABOUT_ID].value.description).toBe('Who our customers are');
  });

  // MUTATION: let `_About` through at the delete, and the entry is gone. Let it through at the
  // type's map, and the replace wipes it. Let the address's whole view through, and the assignment
  // is silent. An `_OrgNode` at each site is the control: its refusal still names client.orgTree.
  it('its delete, a replace of its map and an assignment to an address\'s whole view each throw, and the entry stays', () => {
    const { client, store } = pageAt(STAR);
    client.simulateFanout('_About', ABOUT_ID, about('Acme'));
    client.simulateFanoutAt(GALAXY, '_About', ABOUT_ID, about('Customer Tracker'));
    expect(() => { delete store.resources._About[ABOUT_ID]; }).toThrow(refusal);
    expect(() => { delete store.at('galaxy')._About[ABOUT_ID]; }).toThrow(refusal);
    expect(() => { store.resources._About = {}; }).toThrow(refusal);
    expect(() => { store.resources._About[ABOUT_ID] = about('Mine'); }).toThrow(refusal);
    expect(() => { (store.resources as Record<string, unknown>)['GALAXY/acme.crm'] = { _About: {} }; }).toThrow(/GALAXY\/acme\.crm'\] holds another mesh node's platform types and is never assigned whole/);
    expect(store.resources._About[ABOUT_ID].value.name).toBe('Acme');
    expect(store.at('galaxy')._About[ABOUT_ID].value.name).toBe('Customer Tracker');
    client.simulateFanout('_OrgNode', ROOT_NODE_ID, node('Own root'));
    expect(() => { store.resources._OrgNode[ROOT_NODE_ID].value.label = 'Mine'; }).toThrow(/read-only.*client\.orgTree/);
    expect(() => { delete store.resources._OrgNode[ROOT_NODE_ID]; }).toThrow(/read-only.*client\.orgTree/);
    expect(client.writesAt).toEqual([]);
  });
});

describe('a page changes the other platform types only as each allows', () => {
  const entry = (typeName: string, value: object) => ({
    value, meta: { validFrom: '2026-12-06T09:00:00.000Z', nodeId: ROOT_NODE_ID, typeName },
  }) as never;

  // The advice is the test: the door refuses the same ops, and a page reads why here first.
  // MUTATIONS: answer every type that takes no `update` with the org tree's advice, and the first
  // two name client.orgTree. Leave a type's other ops out, and `_AgentsFile` says no page deletes one.
  it('a post is created through a transaction, no page writes a round, and a file\'s delete is a transaction', () => {
    const { client, store } = pageAt(STAR);
    client.simulateFanout('_ChatMessage', 'm1', entry('_ChatMessage', { content: 'Hello.' }));
    client.simulateFanout('_ChatRound', 'r1', entry('_ChatRound', { text: 'Reading.' }));
    client.simulateFanoutAt(GALAXY, '_AgentsFile', 'f1', entry('_AgentsFile', { path: 'AGENTS.md', text: 'Be brief.' }));
    expect(() => { store.resources._ChatMessage.m1.value.content = 'Mine'; })
      .toThrow('store.resources._ChatMessage is read-only: a page changes one only by create, through client.resources.transaction');
    expect(() => { store.resources._ChatRound.r1.value.text = 'Mine'; }).toThrow('store.resources._ChatRound is read-only: no page writes one');
    expect(() => { delete store.at('galaxy')._AgentsFile.f1; })
      .toThrow('a page sends every other change (create, delete, undelete) through client.resources.transaction');
    expect(client.writesAt).toEqual([]);
    expect([store.resources._ChatMessage.m1.value.content, store.resources._ChatRound.r1.value.text]).toEqual(['Hello.', 'Reading.']);
    store.at('galaxy')._AgentsFile.f1.value.text = 'Be brief, and kind.';
    expect(client.writesAt).toEqual([{ rt: '_AgentsFile', rid: 'f1', node: 'GALAXY/acme.crm' }]);
  });
});

describe('the store owns the name `at`', () => {
  // The compiler's refusal is the assertion: with `at` left out of `NebulaStore`, the index
  // signature takes the assignment, the directive below goes unused, and the type check fails.
  it('assigning it is a type error, and throws', () => {
    const { store } = pageAt(STAR);
    const typed = store as NebulaStore;
    expect(() => {
      // @ts-expect-error `at` is the store's own, read-only.
      typed.at = 'mine';
    }).toThrow(/store\.at is the store's own/);
    expect(typeof typed.at).toBe('function');
  });
});

describe('a mounted component reading another mesh node\'s view', () => {
  // MUTATION: have another mesh node's view skip `trackRead`, and nothing is subscribed at the Galaxy.
  it('a computed that switches ids subscribes the new one at the Galaxy, and the unmount releases both', async () => {
    const { store, client } = setupVueStore({});
    client.ownAddress = STAR;
    client.simulateConnectionState('connected');
    const Vue = await loadVue();
    const [first, second] = [ROOT_NODE_ID, crypto.randomUUID()];
    const selectedId = Vue.ref(first);
    const showPane = Vue.ref(true);
    document.body.innerHTML = `<div id="app"><node-pane v-if="showPane"></node-pane></div>`;
    const app = Vue.createApp({ setup: () => ({ showPane }) });
    app.component('NodePane', {
      template: `<span class="label">{{ node?.value?.label }}</span>`,
      setup: () => ({ node: Vue.computed(() => store.at('galaxy')._OrgNode[selectedId.value]) }),
    });
    app.mount('#app');
    const atGalaxy = () => client.subscribes.filter((s) => s.node === 'GALAXY/acme.crm').map((s) => s.rid);
    await vi.waitFor(() => expect(atGalaxy()).toEqual([first]));
    client.simulateFanoutAt(GALAXY, '_OrgNode', first, node('Root'));
    await vi.waitFor(() => expect(document.querySelector('.label')?.textContent).toBe('Root'));
    selectedId.value = second;
    await Vue.nextTick();
    await vi.waitFor(() => expect(atGalaxy()).toEqual([first, second]));
    // Nothing was subscribed at the page's own mesh node for either id.
    expect(client.subscribes.filter((s) => s.node === undefined)).toEqual([]);
    showPane.value = false;
    // The harness's grace is 100 ms.
    await vi.waitFor(() => expect(client.unsubscribes.filter((s) => s.node === 'GALAXY/acme.crm').map((s) => s.rid).sort()).toEqual([first, second].sort()));
    app.unmount();
  });
});

describe('the three lists and `lmz` are the store\'s own, as `at` is', () => {
  // No running system is needed: the proxy's `set` trap alone decides an assignment, and the
  // factory's `initialState` filter alone decides what a seed may replace.
  // MUTATIONS: drop a list or `lmz` from the `set` trap, and its assignment is silent. Drop either
  // from the `initialState` filter, and the seed replaces the store's own.
  it('assigning a store list, store.lmz or store.at throws, and a seed naming them is skipped', () => {
    const client = new MockClient({ quietMs: 0 });
    const { store } = createNebulaStore(client, { initialState: { queryDeleted: 'mine', lmz: { mine: true }, app: { kept: 1 } } });
    const own = store as unknown as Record<string, unknown>;
    for (const name of ['queryCurrent', 'queryLatest', 'queryDeleted', 'lmz', 'at']) {
      let thrown: unknown;
      try { own[name] = {}; } catch (e) { thrown = e; }
      expect([name, (thrown as Error | undefined)?.name]).toEqual([name, 'InvalidArgumentError']);
    }
    expect([typeof store.queryCurrent, typeof store.queryLatest, typeof store.queryDeleted]).toEqual(['function', 'function', 'function']);
    expect(store.lmz.connection.state).toBeDefined();
    expect((store.lmz as unknown as Record<string, unknown>).mine).toBeUndefined();
    expect((store as unknown as { app: { kept: number } }).app.kept).toBe(1);
    // A write beneath `lmz` lands as before.
    (store.lmz as unknown as Record<string, unknown>).note = 'x';
    expect((store.lmz as unknown as Record<string, unknown>).note).toBe('x');
  });
});
