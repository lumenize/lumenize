/**
 * v3 factory additions — the spike-port cleanup items, correctness items, and
 * test-gap fills called out in tasks/nebula-frontend.md § Phase 5.3.7-v3 that
 * the spike's carried-forward suites don't cover. These are NEW (not ported), so
 * each was mutation-checked (comment out the targeted code path → the test goes
 * red) per testing.md.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { effect, effectScope } from '@vue/reactivity';
import { setDebugSink, clearDebugSink, type DebugSink } from '@lumenize/debug';
import { createNebulaStore } from '../../../../packages/resources/src/frontend/create-nebula-client';
import { MockClient } from './mock-client';

type Entry = { level: string; namespace: string; message: string; data?: unknown };

function setup(initialState: Record<string, any> = {}) {
  const client = new MockClient({ quietMs: 0 });
  const factory = createNebulaStore(client, { initialState, unsubscribeGraceMs: 50 });
  return { client, factory, store: factory.store };
}

const flushMicrotasks = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

// ──────────────────────────────────────────────────────────────────────────
// Test-gap fill (a): store.ui / store.app pre-seed.
// ──────────────────────────────────────────────────────────────────────────
describe('ui/app pre-seed', () => {
  it('pre-seeds store.ui and store.app as reactive empty objects', () => {
    const { store } = setup({});
    expect(store.ui).toEqual({});
    expect(store.app).toEqual({});
  });

  it('does NOT deep auto-vivify under ui/app (only resources.* vivifies)', () => {
    const { store } = setup({});
    expect(store.ui.nothingHere).toBeUndefined();
    expect(store.app.alsoNothing?.deeper).toBeUndefined();
    // Reading a missing key under ui/app left no vivified container behind.
    expect(store.ui).toEqual({});
    expect(store.app).toEqual({});
  });

  it('writes to ui/app never reach the synced-state middleware (no transaction)', async () => {
    const { store, client } = setup({});
    store.ui = { panelOpen: true };
    store.ui.panelOpen = false;
    store.app = { count: 1 };
    store.app.count = 2;
    await flushMicrotasks();
    expect(client.txns).toHaveLength(0);
    expect(store.ui.panelOpen).toBe(false);
    expect(store.app.count).toBe(2);
  });
});

// ──────────────────────────────────────────────────────────────────────────
// Cleanup: synced-state middleware warns (and drops) when no meta.validFrom exists;
// writes to meta.* pass through without submitting.
// ──────────────────────────────────────────────────────────────────────────
describe('synced-state middleware edge cases', () => {
  let entries: Entry[];
  const sink: DebugSink = (e) => entries.push(e as Entry);
  beforeEach(() => { entries = []; setDebugSink(sink); });
  afterEach(() => { clearDebugSink(); });

  const warns = () =>
    entries.filter((e) => e.namespace === 'lumenize.nebula-frontend' && e.level === 'warn');

  it('warns and drops a .value write when the resource has no meta.validFrom', async () => {
    const { store, client } = setup({
      resources: { todo: { orphan: { value: { title: 'x' } } } }, // no meta.validFrom
    });
    store.resources.todo.orphan.value.title = 'edited';
    await flushMicrotasks();
    expect(client.txns).toHaveLength(0);
    expect(warns().some((e) => /meta\.validFrom/.test(e.message))).toBe(true);
  });

  it('writes to meta.* pass through without submitting a transaction', async () => {
    const { store, client } = setup({
      resources: { todo: { t1: { value: { title: 'x' }, meta: { validFrom: 'e1' } } } },
    });
    store.resources.todo.t1.meta.validFrom = 'user-tampered';
    await flushMicrotasks();
    expect(client.txns).toHaveLength(0); // meta path doesn't match the value regex
    expect(store.resources.todo.t1.meta.validFrom).toBe('user-tampered'); // passes through
  });
});

// ──────────────────────────────────────────────────────────────────────────
// Test-gap fill (b): auto-subscribe error path.
// ──────────────────────────────────────────────────────────────────────────
describe('auto-subscribe error path', () => {
  let entries: Entry[];
  const sink: DebugSink = (e) => entries.push(e as Entry);
  beforeEach(() => { entries = []; setDebugSink(sink); });
  afterEach(() => { clearDebugSink(); });

  const logged = (level: string) => entries.filter(
    (e) => e.namespace === 'lumenize.nebula-frontend' && e.level === level && /auto-subscribe failed/.test(e.message));

  // A page's own read whose subscribe is refused, as on a page with no version, is logged at
  // `error`, where a developer looks: it threw in the render before ADR-026. Mutation: log it at
  // `warn` again → no `error` entry.
  it('a page\'s first read that is refused logs once at error, leaves the path undefined, and raises no unhandled rejection', async () => {
    const { store, client } = setup({});
    client.subscribeResponder = async () => {
      throw Object.assign(new Error('subscribe names a type of this app\'s, which needs an ontology version'), { name: 'InvalidArgumentError' });
    };

    const scope = effectScope();
    scope.run(() => {
      effect(() => { void store.resources?.bad?.['rid-x']?.value; });
    });

    // Subscribe was attempted (refcount 0→1).
    expect(client.subscribes).toEqual([{ rt: 'bad', rid: 'rid-x' }]);
    // The entry stays undefined: the store makes up no entry for an id it was never sent.
    expect(store.resources.bad['rid-x']).toBeUndefined();
    await vi.waitFor(() => expect(logged('error')).toHaveLength(1));
    expect(logged('warn')).toEqual([]);

    // Refcount is still tracked → scope dispose unsubscribes after grace
    // (cleanup happens via the normal scope lifecycle, even on a failed subscribe).
    scope.stop();
    await vi.waitFor(() => {
      expect(client.unsubscribes).toEqual([{ rt: 'bad', rid: 'rid-x' }]);
    });
  });

  // A row a list let go of is subscribed alone while a component reads it, and that subscribe is
  // refused when its person can no longer read the row: expected, since the entry holds the Error
  // the page shows, so it is logged at `debug`. Mutation: log it at `error` → red.
  it('a row its person can no longer read, after its list lets go, logs nothing at error or warn', async () => {
    const { store, client } = setup({});
    const rid = 'unreadable-row';
    client.simulateQueryHold('Deal', rid, true);
    client.simulateFanout('Deal', rid, { value: { title: 'gone soon' }, meta: { validFrom: 'e1' } });
    client.subscribeResponder = async () => { throw Object.assign(new Error('no read'), { name: 'PermissionDeniedError', tier: 'read', nodeId: 'team' }); };
    const scope = effectScope();
    scope.run(() => {
      effect(() => { void store.resources?.Deal?.[rid]?.value; });
    });
    expect(client.subscribes).toEqual([]); // held by the list, so nothing subscribed yet

    client.simulateQueryHold('Deal', rid, false);
    await vi.waitFor(() => expect(logged('debug')).toHaveLength(1));
    expect([logged('error'), logged('warn')]).toEqual([[], []]);
    // The entry stays, so the page can show why the row is out of reach.
    // MUTATION: drop the entry on every refusal → it is gone.
    await Promise.resolve();
    expect(store.resources.Deal[rid]).toBeDefined();
    scope.stop();
  });

  // Any other refusal of that subscribe leaves nothing to keep the entry current, so it goes.
  // MUTATION: keep the entry on every refusal → it stays.
  it('a row whose re-subscribe is refused for another reason leaves the store', async () => {
    const { store, client } = setup({});
    const rid = 'refused-row';
    client.simulateQueryHold('Deal', rid, true);
    client.simulateFanout('Deal', rid, { value: { title: 'gone soon' }, meta: { validFrom: 'e1' } });
    client.subscribeResponder = async () => { throw Object.assign(new Error('bad version'), { name: 'InvalidArgumentError' }); };
    const scope = effectScope();
    scope.run(() => {
      effect(() => { void store.resources?.Deal?.[rid]?.value; });
    });
    expect(store.resources.Deal[rid]).toBeDefined();

    client.simulateQueryHold('Deal', rid, false);
    await vi.waitFor(() => expect(store.resources.Deal[rid]).toBeUndefined());
    scope.stop();
  });
});

// ──────────────────────────────────────────────────────────────────────────
// A read of an id the store was never sent: `undefined` until the host answers, and `null` once it
// says nothing holds the id, as `read` resolves `null` for it (ADR-026). The `/live` scenario
// `absent-read-is-null` drives the same reads against a running host, with a create after.
// ──────────────────────────────────────────────────────────────────────────
describe('a read of an id nothing holds', () => {
  // MUTATION: vivify the id's entry in the get trap again → it reads `{}` before any answer.
  // MUTATION: make the adapter's `applyAbsent` write nothing → it stays `undefined`.
  it('reads undefined until the host answers, then null', async () => {
    const { store, client } = setup({});
    let answer!: (v: unknown) => void;
    client.subscribeResponder = () => new Promise((resolve) => { answer = resolve; });
    const scope = effectScope();
    scope.run(() => { effect(() => { void store.resources.todo['absent']; }); });
    expect(client.subscribes).toEqual([{ rt: 'todo', rid: 'absent' }]);
    expect(store.resources.todo['absent']).toBeUndefined();
    answer(null);
    await vi.waitFor(() => expect(store.resources.todo['absent']).toBeNull());
    scope.stop();
  });

  // MUTATION: vivify a profile's entry in the get trap again → it reads `{}` before any answer.
  it('a profile reads undefined until its answer arrives', () => {
    const { store, client } = setup({});
    const scope = effectScope();
    scope.run(() => { effect(() => { void store.lmz.profiles['p1']; }); });
    expect(client.profileSubscribes).toEqual([{ profileId: 'p1' }]);
    expect(store.lmz.profiles['p1']).toBeUndefined();
    scope.stop();
  });
});

// ──────────────────────────────────────────────────────────────────────────
// Correctness: re-entrancy guard on the middleware chain.
// ──────────────────────────────────────────────────────────────────────────
describe('re-entrancy guard', () => {
  it('a middleware UNCONDITIONALLY writing back to its OWN path does not infinite-loop', () => {
    const { store, factory } = setup({ x: 0 });
    let calls = 0;
    factory.use(({ path, context }) => {
      if (path === 'x' && context.source === 'local') {
        calls++;
        // A DIFFERENT value each fire — without the re-entrancy guard this
        // re-enters the chain endlessly (deep-equal dedup can't stop it since
        // the value keeps changing) → stack overflow. The guard makes the
        // same-path write-back skip the chain (direct to Vue).
        store.x = 100 + calls;
      }
      return undefined;
    });
    expect(() => { store.x = 5; }).not.toThrow();
    // Middleware ran once for the outer write; the same-path write-back skipped
    // the chain (so `calls` stays 1), and the outer write's value wins.
    expect(calls).toBe(1);
    expect(store.x).toBe(5);
  });

  it('a middleware writing to a DIFFERENT resource path fires that path\'s chain exactly once and submits it', async () => {
    const { store, client, factory } = setup({
      resources: {
        todo: {
          a: { value: { title: 'A' }, meta: { validFrom: 'eA' } },
          b: { value: { title: 'B' }, meta: { validFrom: 'eB' } },
        },
      },
    });
    const seen: string[] = [];
    factory.use(({ path, context }) => {
      if (context.source !== 'local') return undefined;
      seen.push(path);
      if (path === 'resources.todo.a.value.title') {
        // Cross-path write-back — must NOT be suppressed by the guard.
        store.resources.todo.b.value.title = 'B-edited';
      }
      return undefined;
    });

    store.resources.todo.a.value.title = 'A-edited';
    await flushMicrotasks();

    // Each path's middleware fired exactly once (a guard keyed too coarsely —
    // a global flag or prefix — would suppress b's chain and fail this).
    expect(seen.filter((p) => p === 'resources.todo.a.value.title')).toHaveLength(1);
    expect(seen.filter((p) => p === 'resources.todo.b.value.title')).toHaveLength(1);
    // Both resources submitted.
    expect(client.txns.filter((t) => t.rid === 'a')).toHaveLength(1);
    expect(client.txns.filter((t) => t.rid === 'b')).toHaveLength(1);
    // Both painted optimistically.
    expect(store.resources.todo.a.value.title).toBe('A-edited');
    expect(store.resources.todo.b.value.title).toBe('B-edited');
  });
});

// ──────────────────────────────────────────────────────────────────────────
// The org tree: the factory opens the tree's query, and its nodes are `_OrgNode` resources.
// ──────────────────────────────────────────────────────────────────────────
describe('the org tree in the store', () => {
  // An entry is filed as the type its snapshot stamps, so the fixture stamps the type it is pushed as.
  const node = (label: string, typeName = '_OrgNode') => ({
    value: { slug: 'root', label, parents: [], grants: {} },
    meta: { validFrom: '2026-12-02T09:00:00.000Z', nodeId: 'n1', typeName },
  }) as never;

  // MUTATION: open no tree query in the factory, and the count stays 0.
  // MUTATION: hand the client the `_OrgNode` view before the tree's query has read, and the first
  // read is the view, which answers `null` for every node where `permissionAt` must wait.
  it('the factory opens the tree\'s query once at its start, and hands the client its own `_OrgNode` entries once it has read', async () => {
    const { store, client } = setup({});
    expect(client.treeOpens).toBe(1);
    expect('orgTree' in store.lmz).toBe(false);
    expect(client.treeSource!(), 'before the tree\'s query has read').toBeUndefined();
    await flushMicrotasks();
    client.simulateFanout('_OrgNode', 'n1', node('Root'));
    expect(store.resources._OrgNode.n1.value.label).toBe('Root');
    expect(client.treeSource!()).toBe(store.resources._OrgNode);
  });

  // MUTATION: open the tree only at the factory's start → the source answers undefined for good.
  it('a refused first read of the tree is asked again by the next read of the source', async () => {
    const client = new MockClient({ quietMs: 0 });
    client.treeReady = Promise.reject(new Error('TimeoutError'));
    client.treeReady.catch(() => {});
    const { store } = createNebulaStore(client, { unsubscribeGraceMs: 50 });
    await flushMicrotasks();
    expect(client.treeOpens).toBe(1);
    client.treeReady = Promise.resolve();
    expect(client.treeSource!(), 'the read that asks again still waits').toBeUndefined();
    expect(client.treeOpens).toBe(2);
    await flushMicrotasks();
    client.simulateFanout('_OrgNode', 'n1', node('Root'));
    expect(client.treeSource!()).toBe(store.resources._OrgNode);
    expect(client.treeOpens, 'a held tree is not opened again').toBe(2);
  });

  // MUTATION: let a local write under a `_` type through, and the label changes and a transaction goes.
  it('a write under a type whose name starts with `_` throws, naming client.orgTree, and sends nothing', async () => {
    const { store, client } = setup({});
    client.simulateFanout('_OrgNode', 'n1', node('Root'));
    expect(() => { store.resources._OrgNode.n1.value.label = 'Mine'; }).toThrow(/read-only.*client\.orgTree/);
    expect(() => { client.simulateFanout('_InviteStatus', 's1', node('Root', '_InviteStatus')); store.resources._InviteStatus.s1.value.label = 'accepted'; })
      .toThrow(/read-only/);
    await flushMicrotasks();
    expect(store.resources._OrgNode.n1.value.label).toBe('Root');
    expect(client.txns).toHaveLength(0);
  });
});

// ──────────────────────────────────────────────────────────────────────────
// Cleanup: connection-state replay at creation (order-irrelevant).
// ──────────────────────────────────────────────────────────────────────────
describe('connection-state replay', () => {
  it('replays the client\'s current connection state at creation (not transitions-only)', () => {
    const client = new MockClient({ quietMs: 0 });
    // Drive to 'connected' BEFORE the factory exists — a transitions-only
    // implementation would never see this and would leave state 'disconnected'.
    client.simulateConnectionState('connected');

    const factory = createNebulaStore(client, {});
    expect(factory.store.lmz.connection.state).toBe('connected');
    expect(factory.store.lmz.connection.connected).toBe(true);
    expect(typeof factory.store.lmz.connection.lastConnectedAt).toBe('number');
  });
});
