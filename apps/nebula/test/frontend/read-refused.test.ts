/**
 * A refused read reaches the page as `readError`, on the entry or on the query, and the store adds
 * no toast for it: the page shows the refusal where the data would be (`AGENTS.md`).
 *
 * These tests mount real Vue templates over the factory, because what a page shows after a refusal
 * lands is decided by a render. The last one is the page a built app wrote on 2026-12-18, where a
 * revoke refused a list and the query of its items, and the items' query was no longer rendered.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { setupVueStore, loadVue } from './vue-harness';
import { PermissionDeniedError } from '../../../../packages/resources/src/errors';

const SETTLE_MS = 50;
const settle = () => new Promise((r) => setTimeout(r, SETTLE_MS));
const DESCRIPTOR = { typeName: 'Doc', nodeId: 'deals', filter: {} };

afterEach(() => { document.body.innerHTML = ''; });

async function mount(template: string, setup: (store: any) => Record<string, unknown>, before?: (client: any) => void) {
  const harness = setupVueStore();
  before?.(harness.client);
  const { createApp } = await loadVue();
  document.body.innerHTML = `<div id="app">${template}</div>`;
  const app = createApp({ setup: () => ({ store: harness.store, ...setup(harness.store) }) });
  app.mount('#app');
  await settle();
  return { ...harness, app };
}

const text = () => document.getElementById('app')!.textContent!.replace(/\s+/g, ' ').trim();

describe('a refused read', () => {
  it("of an entry reaches the page as its readError, and adds no toast", async () => {
    const { client, store } = await mount(
      `<span v-if="store.resources.Doc['r1']?.readError">refused</span><span v-else>{{ store.resources.Doc['r1']?.value?.title ?? 'loading' }}</span>`,
      () => ({}));
    client.simulateReadRefused('Doc', 'r1', new PermissionDeniedError('read', 'deals'));
    await settle();
    expect(text(), 'the page must see the refusal as the entry\'s readError').toBe('refused');
    expect(store.lmz.toasts, 'a refused read must add no toast').toEqual([]);
  });

  it("of a query reaches the page as its readError, and adds no toast", async () => {
    const { store } = await mount(
      `<span v-if="q.readError">refused</span><span v-else>{{ q.ids?.length ?? 'loading' }}</span>`,
      (s) => ({ q: s.queryCurrent(DESCRIPTOR) }),
      (client) => { client.queryResponder = () => Promise.reject(new PermissionDeniedError('read', 'deals')); });
    expect(text(), "the page must see the refusal as the query's readError").toBe('refused');
    expect(store.lmz.toasts, 'a refused read must add no toast').toEqual([]);
  });

  it('a page that shows a refused read only as a skeleton gets no toast', async () => {
    const { client, store } = await mount(`<span>{{ store.resources.Doc['r1']?.value?.title ?? 'loading' }}</span>`, () => ({}));
    client.simulateReadRefused('Doc', 'r1', new PermissionDeniedError('read', 'deals'));
    await settle();
    expect(text(), 'fixture guard: the page shows the skeleton').toBe('loading');
    expect(store.lmz.toasts, 'a refused read must add no toast, shown or not').toEqual([]);
  });

  it.each(['list first', 'items first', 'together'])('a revoke that refuses an open list and its items, %s, shows the list refused and adds no toast', async (order) => {
    const harness = setupVueStore();
    let rejectItems!: (e: Error) => void;
    harness.client.queryResponder = () => new Promise<void>((_, rej) => { rejectItems = rej; });
    const { createApp, computed } = await loadVue();
    document.body.innerHTML = `<div id="app">
      <div v-if="entry?.readError">You cannot see this list.</div>
      <div v-else-if="!entry?.value">loading</div>
      <div v-else>{{ entry.value.name }} <span v-if="items?.readError">items refused</span><span v-else>{{ items?.ids?.length ?? 'items loading' }}</span></div>
    </div>`;
    createApp({ setup: () => {
      // The built app's shape: the items' query hangs off the list's node, in a computed only
      // the list's own branch renders.
      const entry = computed(() => harness.store.resources.ShoppingList['l1']);
      const nodeId = computed(() => entry.value?.meta?.nodeId);
      const items = computed(() => nodeId.value ? harness.store.queryCurrent({ typeName: 'ShoppingItem', nodeId: nodeId.value }) : undefined);
      return { entry, items };
    } }).mount('#app');
    await settle();
    harness.client.simulateFanout('ShoppingList', 'l1', { value: { name: 'Groceries' }, meta: { nodeId: 'n1', validFrom: '2026-12-18T00:00:00.000Z' } } as never);
    await settle();
    expect(text(), 'fixture guard: the list and its items are open').toBe('Groceries items loading');
    const refused = () => new PermissionDeniedError('read', 'n1');
    if (order === 'list first') { harness.client.simulateReadRefused('ShoppingList', 'l1', refused()); await settle(); rejectItems(refused()); }
    else if (order === 'items first') { rejectItems(refused()); await settle(); harness.client.simulateReadRefused('ShoppingList', 'l1', refused()); }
    else { rejectItems(refused()); harness.client.simulateReadRefused('ShoppingList', 'l1', refused()); }
    await settle();
    expect(text(), 'the page must show the list refused').toBe('You cannot see this list.');
    expect(harness.store.lmz.toasts, 'a page that shows the refusal must get no toast').toEqual([]);
  });
});

it('one descriptor read twice is one object', () => {
  const { store } = setupVueStore();
  expect(store.queryCurrent(DESCRIPTOR), 'store.queryCurrent must hand back one object per query').toBe(store.queryCurrent(DESCRIPTOR));
});
