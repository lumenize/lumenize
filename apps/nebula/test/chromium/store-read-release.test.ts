/**
 * A store read whose input changes lets go of what it read before, while its component still
 * renders: through a `computed`, a `watchEffect` and a template read, each in a Vapor component. A
 * key some reader in the component still reads is kept. `store.queryCurrent` holds a query by its hash the
 * way an entry is held by its key, through the same `trackRead`, so an entry's key stands in for a
 * query's hash here.
 *
 * In the `chromium` project because it measures when Vue's runtime unlinks a reader from what it
 * stopped reading, under `createVaporApp` as our pages run. It needs no running system: the store sits
 * over the `MockClient` the `frontend` project's probes use, which records each subscribe and dispose.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createVaporApp, nextTick } from 'vue';
import { setupVueStore } from '../frontend/vue-harness';
import ReadsByComputed from './vapor/ReadsByComputed.vue';
import ReadsByWatchEffect from './vapor/ReadsByWatchEffect.vue';
import ReadsInTemplate from './vapor/ReadsInTemplate.vue';
import ReadsSwitchedAndFixed from './vapor/ReadsSwitchedAndFixed.vue';
import { fixed, holder, selected } from './vapor/release-state';

const todo = (title: string) => ({ value: { title }, meta: { validFrom: 'e0' } });
const mounted: { unmount(): void; host: HTMLElement }[] = [];
afterEach(() => {
  for (const m of mounted.splice(0)) { m.unmount(); m.host.remove(); }
  holder.store = undefined;
});

/** A store holding `first` and `second`, and `component` mounted over it reading `first`. */
async function mountReader(component: typeof ReadsByComputed) {
  const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
  const { store, client } = setupVueStore({ initialState: { resources: { Todo: { [first]: todo('first'), [second]: todo('second') } } } });
  holder.store = store;
  selected.value = first;
  fixed.value = first;
  const host = document.createElement('div');
  host.id = `release-${crypto.randomUUID()}`;
  document.body.appendChild(host);
  const app = createVaporApp(component);
  app.mount(`#${host.id}`);
  mounted.push({ unmount: () => app.unmount(), host });
  await vi.waitFor(() => expect(client.subscribes.map((s) => s.rid)).toContain(first));
  return { client, first, second, host };
}

describe('a reader whose input changes', () => {
  // Mutation: in `sweepScopes`, skip the release (`continue` before `reads.delete`) → `first` is never disposed.
  it.each([
    ['a computed', ReadsByComputed, 'by-computed'],
    ['a watchEffect', ReadsByWatchEffect, 'by-watch-effect'],
    ['a template read', ReadsInTemplate, 'in-template'],
  ] as const)('%s lets go of the old key while its component renders', async (_label, component, testId) => {
    const { client, first, second, host } = await mountReader(component);
    selected.value = second;
    await nextTick();
    await vi.waitFor(() => expect(host.querySelector(`[data-testid="${testId}"]`)?.textContent).toBe('second'));
    await vi.waitFor(() => expect(client.subscribes.map((s) => s.rid), 'the new key is subscribed').toContain(second));
    // The harness's grace is 100 ms.
    await vi.waitFor(() => expect(client.unsubscribes.map((s) => s.rid), 'the old key is let go').toContain(first));
    expect(client.unsubscribes.map((s) => s.rid), 'the key still read is kept').not.toContain(second);
    expect(host.isConnected, 'the component still renders').toBe(true);
  });

  // Mutation: in `sweepScopes`, release every swept key whatever its mark says → `first` is disposed.
  it('keeps a key another reader in the component still reads', async () => {
    const { client, first, second, host } = await mountReader(ReadsSwitchedAndFixed);
    selected.value = second;
    await nextTick();
    await vi.waitFor(() => expect(host.querySelector('[data-testid="switched"]')?.textContent).toBe('second'));
    await new Promise((r) => setTimeout(r, 300));
    expect(client.unsubscribes.map((s) => s.rid), 'the template still reads the first key').not.toContain(first);
    expect(host.querySelector('[data-testid="fixed"]')?.textContent).toBe('first');
  });
});
