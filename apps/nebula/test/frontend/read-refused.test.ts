/**
 * A refused read that nothing on the page shows adds a toast; one the page shows adds none.
 *
 * The store decides from what a render read: a read of `readError` through the store marks the
 * entry or query as shown. These tests mount real Vue templates over the factory, because the
 * decision turns on what a render reads after the refusal lands, which only a render can say.
 * `toasts-in-an-app` drives the same pair of pages on a running stack, refused by a real host.
 */
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { setDebugSink, clearDebugSink, type DebugLogOutput } from '@lumenize/debug';
import { setupVueStore, loadVue } from './vue-harness';
import { PermissionDeniedError } from '../../../../packages/resources/src/errors';

const CANNOT_SEE = { message: 'You cannot see part of this page.', color: 'warning' };
const SETTLE_MS = 50;
const settle = () => new Promise((r) => setTimeout(r, SETTLE_MS));
const DESCRIPTOR = { typeName: 'Doc', nodeId: 'deals', filter: {} };

const entries: DebugLogOutput[] = [];
beforeEach(() => { entries.length = 0; setDebugSink((e) => entries.push(e)); });
afterEach(() => { document.body.innerHTML = ''; clearDebugSink(); });
/** What the store logged for a refused read no render showed. */
const unshown = () => entries.filter((e) => e.message === 'refused read not shown')
  .map((e) => ({ level: e.level, key: (e.data as { key?: string } | undefined)?.key }));

async function mount(template: string, setup: (store: any) => Record<string, unknown>) {
  const harness = setupVueStore();
  const { createApp } = await loadVue();
  document.body.innerHTML = `<div id="app">${template}</div>`;
  const app = createApp({ setup: () => ({ store: harness.store, ...setup(harness.store) }) });
  app.mount('#app');
  await settle();
  return { ...harness, app };
}

const text = () => document.getElementById('app')!.textContent!.trim();

describe('a refused read of an entry', () => {
  const SKELETON = `<span>{{ store.resources.Doc['r1']?.value?.title ?? 'loading' }}</span>`;
  const SHOWN = `<span v-if="store.resources.Doc['r1']?.readError">refused</span>${SKELETON.replace('<span>', '<span v-else>')}`;

  it('shown only as a skeleton adds one toast', async () => {
    const { client, store } = await mount(SKELETON, () => ({}));
    client.simulateReadRefused('Doc', 'r1', new PermissionDeniedError('read', 'deals'));
    await settle();
    expect(text(), 'fixture guard: the page shows the skeleton').toBe('loading');
    expect(store.lmz.toasts, 'a refusal the page does not show must add one toast').toEqual([CANNOT_SEE]);
    expect(unshown(), 'the store names the read the toast is for').toEqual([{ level: 'error', key: '//r1' }]);
  });

  it('shown in a readError branch adds none', async () => {
    const { client, store } = await mount(SHOWN, () => ({}));
    client.simulateReadRefused('Doc', 'r1', new PermissionDeniedError('read', 'deals'));
    await settle();
    expect(text(), 'fixture guard: the page shows the refusal').toBe('refused');
    expect(store.lmz.toasts, 'a refusal the page shows must add no toast').toEqual([]);
  });

  it('the Error it already holds, written again, adds none', async () => {
    const { client, store } = await mount(SHOWN, () => ({}));
    const error = new PermissionDeniedError('read', 'deals');
    client.simulateReadRefused('Doc', 'r1', error);
    await settle();
    client.simulateReadRefused('Doc', 'r1', error);
    await settle();
    expect(store.lmz.toasts, 'the same Error again renders nothing, so it must add no toast').toEqual([]);
  });

  it('refused once nothing reads it adds none', async () => {
    const { client, store } = await mount('<span>empty</span>', () => ({}));
    client.simulateReadRefused('Doc', 'r1', new PermissionDeniedError('read', 'deals'));
    await settle();
    expect(store.lmz.toasts, 'an entry nothing reads is not on the page, so it must add no toast').toEqual([]);
  });

  it('twenty refused at two nodes add one toast, naming no node', async () => {
    const ids = Array.from({ length: 20 }, (_, i) => `r${i}`);
    const { client, store } = await mount(
      `<span v-for="id in ids" :key="id">{{ store.resources.Doc[id]?.value?.title ?? '.' }}</span>`,
      () => ({ ids }),
    );
    ids.forEach((id, i) => client.simulateReadRefused('Doc', id, new PermissionDeniedError('read', i % 2 ? 'deals' : 'leads')));
    await settle();
    expect(store.lmz.toasts, 'twenty refusals must add one toast').toEqual([CANNOT_SEE]);
    expect(JSON.stringify(store.lmz.toasts)).not.toMatch(/deals|leads/);
  });

  it('a refusal that is not a permission says part of the page could not load', async () => {
    const { client, store } = await mount(SKELETON, () => ({}));
    client.simulateReadRefused('Doc', 'r1', new Error('the host could not read it'));
    await settle();
    expect(store.lmz.toasts, 'another refusal must name no permission').toEqual([{ message: 'Part of this page could not load.', color: 'warning' }]);
  });
});

describe("a refused read of a query's object", () => {
  const refuse = (client: any) => { client.queryResponder = () => Promise.reject(new PermissionDeniedError('read', 'deals')); };

  it('shown only as a skeleton adds one toast', async () => {
    const harness = setupVueStore();
    refuse(harness.client);
    const { createApp } = await loadVue();
    document.body.innerHTML = `<div id="app"><span>{{ q.ids?.length ?? 'loading' }}</span></div>`;
    createApp({ setup: () => ({ q: harness.store.queryCurrent(DESCRIPTOR) }) }).mount('#app');
    await settle();
    expect(text(), 'fixture guard: the page shows the skeleton').toBe('loading');
    expect(harness.store.lmz.toasts, "a query's refusal the page does not show must add one toast").toEqual([CANNOT_SEE]);
  });

  it('shown in a readError branch adds none', async () => {
    const harness = setupVueStore();
    refuse(harness.client);
    const { createApp } = await loadVue();
    document.body.innerHTML = `<div id="app"><span v-if="q.readError">refused</span><span v-else>{{ q.ids?.length ?? 'loading' }}</span></div>`;
    createApp({ setup: () => ({ q: harness.store.queryCurrent(DESCRIPTOR) }) }).mount('#app');
    await settle();
    expect(text(), 'fixture guard: the page shows the refusal').toBe('refused');
    expect(harness.store.lmz.toasts, "a query's refusal the page shows must add no toast").toEqual([]);
  });

  it('one descriptor read twice is one object', async () => {
    const { store } = setupVueStore();
    expect(store.queryCurrent(DESCRIPTOR), 'store.queryCurrent must hand back one object per query').toBe(store.queryCurrent(DESCRIPTOR));
  });
});
