/**
 * What the store subscribes to when a live query holds the entries a component reads, and when it
 * lets go of them. A query keeps every row of its list current, so a read of a row subscribes to
 * nothing; the store subscribes only to a row a query let go of while a component still reads it.
 *
 * This runs in the jsdom lane, against the MockClient, because the order it turns on is Vue's own:
 * `onBeforeUnmount`, where a list disposes its query, runs before the component's scope stops and
 * releases its reads. The `/live` scenario `query-holds-its-result` counts subscribes on a running
 * stack while a page is mounted, and cannot unmount a list on cue.
 */
import { describe, it, expect, vi } from 'vitest';
import { setupVueStore, loadVue } from './vue-harness';

function rowsHeldByAQuery(client: ReturnType<typeof setupVueStore>['client'], rids: string[]): void {
  for (const rid of rids) {
    client.simulateQueryHold('Deal', rid, true);
    client.simulateFanout('Deal', rid, { value: { title: `deal ${rid.slice(0, 4)}` }, meta: { validFrom: 'e1' } });
  }
}

/** A microtask after anything queued so far, which is when the store decides on a released row. */
async function afterQueuedMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('the store and a live query that holds what a component reads', () => {
  // MUTATION: decide in the hold handler itself rather than a microtask later, and the unmount
  // opens a subscription for each of the three rows.
  it('a list that disposes its query as it unmounts opens no subscription for its rows', async () => {
    const { store, client } = setupVueStore({ unsubscribeGraceMs: 1000 });
    const { createApp, nextTick, onBeforeUnmount } = await loadVue();
    const rids = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    rowsHeldByAQuery(client, rids);
    document.body.innerHTML = `<div id="app"><span v-for="rid in rids" :key="rid">{{ store.resources.Deal[rid]?.value?.title }}</span></div>`;
    const app = createApp({
      setup() {
        // The list's `query[Symbol.dispose]()`: its query lets go of every row it held.
        onBeforeUnmount(() => { for (const rid of rids) client.simulateQueryHold('Deal', rid, false); });
        return { store, rids };
      },
    });
    app.mount('#app');
    await nextTick();
    expect(document.querySelectorAll('#app span')).toHaveLength(3);
    expect(client.subscribes).toEqual([]);

    app.unmount();
    await afterQueuedMicrotasks();
    expect(client.subscribes).toEqual([]);
  });

  // The positive control for the test above: the same release, with the reader still mounted.
  it('a pane still reading a row its query let go of subscribes to it once, and lets go when a query holds it again', async () => {
    const { store, client } = setupVueStore({ unsubscribeGraceMs: 1000 });
    const { createApp, nextTick } = await loadVue();
    const rid = crypto.randomUUID();
    rowsHeldByAQuery(client, [rid]);
    document.body.innerHTML = `<div id="app"><span>{{ store.resources.Deal['${rid}']?.value?.title }}</span></div>`;
    const app = createApp({ setup: () => ({ store }) });
    app.mount('#app');
    await nextTick();
    expect(client.subscribes).toEqual([]);

    client.simulateQueryHold('Deal', rid, false);
    await vi.waitFor(() => { expect(client.subscribes.map((s) => s.rid)).toEqual([rid]); });
    client.simulateQueryHold('Deal', rid, true);
    expect(client.unsubscribes.map((s) => s.rid)).toEqual([rid]);
    app.unmount();
  });

  // A page walks a type's entries, as it walks the tree's nodes, so one nothing keeps current must go.
  // MUTATIONS: keep an entry no query holds and nothing reads, and the row a query let go of stays
  // in the store; keep one whose own subscribe found no such resource, and the pane's row stays;
  // drop one the page subscribed to itself, and its entry goes though its pushes still arrive; drop
  // one whose own subscribe was refused for `read`, and the entry holding its refusal goes.
  it('a row its query let go of leaves the store when nothing reads it, and when the pane reading it finds it gone, and stays when it finds it unreadable', async () => {
    const { store, client } = setupVueStore({ unsubscribeGraceMs: 1000 });
    const { createApp, nextTick } = await loadVue();
    const [unread, read, kept, own, denied] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    rowsHeldByAQuery(client, [unread, read, kept, own, denied]);
    client.subscribedByPage.add(own);
    // The pane reads three rows. One's own subscribe finds it gone, as after a wipe; one's is refused
    // for `read`; the third's answers. The mock writes no Error on an entry, so the entry kept for the
    // refused row keeps the value it held, where the real Client writes the Error in its place
    // (`nebula-client-denied.test.ts`): the value shows only that the entry was not dropped.
    client.subscribeResponder = async (_rt: string, rid: string) => {
      if (rid === read) throw new Error(`Resource '${rid}' not found — cannot subscribe before create`);
      if (rid === denied) throw Object.assign(new Error('no read'), { name: 'PermissionDeniedError', tier: 'read', nodeId: 'team' });
      return { value: { title: 'kept' }, meta: { validFrom: 'e2' } } as never;
    };
    document.body.innerHTML = `<div id="app"><span>{{ store.resources.Deal['${read}']?.value?.title }}{{ store.resources.Deal['${kept}']?.value?.title }}{{ store.resources.Deal['${denied}']?.value?.title }}</span></div>`;
    const app = createApp({ setup: () => ({ store }) });
    app.mount('#app');
    await nextTick();
    expect(Object.keys(store.resources.Deal).sort()).toEqual([unread, read, kept, own, denied].sort());

    for (const rid of [unread, read, kept, own, denied]) client.simulateQueryHold('Deal', rid, false);
    // The pane's template reads its row again as it re-renders, which leaves an entry with no
    // value where the row was, as a read of any resource not yet held does.
    const withValue = () => Object.entries(store.resources.Deal as Record<string, { value?: unknown }>)
      .filter(([, entry]) => entry?.value !== undefined).map(([rid]) => rid);
    await vi.waitFor(() => expect(withValue().sort()).toEqual([kept, own, denied].sort()));
    expect(unread in store.resources.Deal).toBe(false);
    expect(client.subscribes.map((s) => s.rid).sort()).toEqual([read, kept, denied].sort());
    app.unmount();
  });

  // MUTATION: drop the microtask's check that no query holds the row now, and the pane subscribes
  // to a row a query keeps current.
  it('a row one query lets go of and another takes up in the same step opens no subscription', async () => {
    const { store, client } = setupVueStore({ unsubscribeGraceMs: 1000 });
    const { createApp, nextTick } = await loadVue();
    const rid = crypto.randomUUID();
    rowsHeldByAQuery(client, [rid]);
    document.body.innerHTML = `<div id="app"><span>{{ store.resources.Deal['${rid}']?.value?.title }}</span></div>`;
    const app = createApp({ setup: () => ({ store }) });
    app.mount('#app');
    await nextTick();

    // A deal moving from open to won: the open list lets go, and the won list takes it up.
    client.simulateQueryHold('Deal', rid, false);
    client.simulateQueryHold('Deal', rid, true);
    await afterQueuedMicrotasks();
    expect(client.subscribes).toEqual([]);
    app.unmount();
  });

  // MUTATION: in the grace-cancel branch, only bump the count, and the pane mounted again holds a
  // read of a row nothing keeps current.
  it('a pane mounted again within the grace period subscribes to a row its query let go of while it was away', async () => {
    const { store, client } = setupVueStore({ unsubscribeGraceMs: 5000 });
    const { createApp, nextTick } = await loadVue();
    const rid = crypto.randomUUID();
    rowsHeldByAQuery(client, [rid]);
    const mountPane = () => {
      document.body.innerHTML = `<div id="app"><span>{{ store.resources.Deal['${rid}']?.value?.title }}</span></div>`;
      const app = createApp({ setup: () => ({ store }) });
      app.mount('#app');
      return app;
    };

    const first = mountPane();
    await nextTick();
    first.unmount();                                   // its read goes into the grace period
    client.simulateQueryHold('Deal', rid, false);      // the query lets go while nothing reads it
    await afterQueuedMicrotasks();
    expect(client.subscribes).toEqual([]);

    const second = mountPane();                        // within the grace period
    await nextTick();
    expect(client.subscribes.map((s) => s.rid)).toEqual([rid]);
    second.unmount();
  });
});
