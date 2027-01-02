/**
 * A store read made by a getter Vue runs outside its component still subscribes, and lets go when
 * its owner goes, in Vapor components mounted as an app mounts them.
 *
 * Vue re-runs a computed's getter during a render's dirty check, and a watcher's from the scheduler,
 * so the store finds the scopes that own a read by walking Vue's subscriber links. These are
 * `q-computed-switch.test.ts`'s cases on Vapor's runtime, less the one `store-read-release.test.ts`
 * already holds: a computed switching to an id the store holds. A Vue bump that moves
 * `setActiveSub`, or how Vapor links a render effect to its scope, reds this file.
 *
 * In the `chromium` project because it measures when Vue's runtime runs a getter and unlinks a
 * reader, under `createVaporApp` in a real browser. It needs no running system: the store sits over
 * the `MockClient` the `frontend` project's probes use, which records each subscribe and dispose.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { computed, nextTick } from 'vue';
import { setupVueStore } from '../frontend/vue-harness';
import ReadsByComputed from './vapor/ReadsByComputed.vue';
import SwitchByWatch from './vapor/SwitchByWatch.vue';
import PaneOnPage from './vapor/PaneOnPage.vue';
import DetailThroughList from './vapor/DetailThroughList.vue';
import ProfileBadge from './vapor/ProfileBadge.vue';
import ShowsShared from './vapor/ShowsShared.vue';
import NestedScope from './vapor/NestedScope.vue';
import { mountAsApp as mount, unmountAll } from './mount-as-app';
import { holder, selected } from './vapor/release-state';
import { branch, listShown, outside, paneShown, profileId, seen } from './vapor/switch-state';

const todo = (title: string) => ({ value: { title }, meta: { validFrom: 'e0' } });
afterEach(() => {
  unmountAll();
  holder.store = undefined;
  seen.length = 0;
  paneShown.value = true;
  listShown.value = false;
  profileId.value = undefined;
  outside.computed = undefined;
  branch.scope = undefined;
});

/** A store holding `held`, with `selected` on its first id. */
function storeOver(held: Record<string, unknown>) {
  const setup = setupVueStore({ initialState: { resources: { Todo: held } } });
  holder.store = setup.store;
  selected.value = Object.keys(held)[0] ?? '';
  return setup;
}

const rids = (list: Array<{ rid: string }>) => list.map((s) => s.rid);

describe('a store read a getter makes outside its component', () => {
  // Mutation: in `trackRead`, take `owners` as `[]` in place of `scopesOwning(reader)` → the read in
  // the dirty check finds no scope, and `second` is never subscribed.
  it('a computed subscribes an id the store never held', async () => {
    const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
    const { client } = storeOver({ [first]: todo('first') });
    const { host } = mount(ReadsByComputed);
    await vi.waitFor(() => expect(rids(client.subscribes)).toContain(first));
    expect(host.querySelector('[data-testid="by-computed"]')?.textContent).toBe('first');
    selected.value = second;
    await vi.waitFor(() => expect(rids(client.subscribes), 'the id the computed switched to is subscribed').toContain(second));
  });

  // Mutation: the same `owners` as `[]` → the watcher's re-run, from the scheduler, subscribes nothing.
  it('a watch getter subscribes the id it switches to', async () => {
    const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
    const { client } = storeOver({ [first]: todo('first') });
    mount(SwitchByWatch);
    await vi.waitFor(() => expect(rids(client.subscribes)).toContain(first));
    selected.value = second;
    await vi.waitFor(() => expect(seen.length).toBe(2));
    await vi.waitFor(() => expect(rids(client.subscribes), 'the id the watch switched to is subscribed').toContain(second));
  });

  // Mutation: in `trackInScope`, drop the `onScopeDispose` that decrements a scope's reads → the
  // pane's scope stops and neither id is let go.
  it('the pane\'s unmount lets go of the id its computed switched to, while the page stays', async () => {
    const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
    const { client } = storeOver({ [first]: todo('first') });
    const { host } = mount(PaneOnPage);
    await vi.waitFor(() => expect(rids(client.subscribes)).toContain(first));
    selected.value = second;
    await vi.waitFor(() => expect(rids(client.subscribes)).toContain(second));
    paneShown.value = false;
    await nextTick();
    expect(host.querySelector('[data-testid="by-computed"]'), 'the pane is gone').toBeNull();
    expect(host.querySelector('[data-testid="page"]'), 'the page stays').not.toBeNull();
    // The harness's grace is 100 ms.
    await vi.waitFor(() => expect(rids(client.unsubscribes), 'the pane\'s ids are let go').toEqual(expect.arrayContaining([first, second])));
  });

  // Mutation: in `scopesOwning`, walk on past a scope it found → the branch's read is held by the
  // component's scope too, and survives the branch.
  it('a read in a scope nested in a component is let go when that scope stops, while the component stays', async () => {
    const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
    const { client } = storeOver({ [first]: todo('first') });
    const { host } = mount(NestedScope);
    await vi.waitFor(() => expect(rids(client.subscribes)).toContain(first));
    selected.value = second;
    await vi.waitFor(() => expect(rids(client.subscribes)).toContain(second));
    branch.scope!.stop();
    await vi.waitFor(() => expect(rids(client.unsubscribes), 'the branch\'s ids are let go').toEqual(expect.arrayContaining([first, second])));
    expect(host.querySelector('[data-testid="nested"]'), 'the component stays').not.toBeNull();
  });

  // Mutation: in `scopesOwning`, skip any link whose `sub` is not an `EffectScope` → the computed,
  // linked only to the render effect that reads it, finds no owner, and the profile is never subscribed.
  it('a computed whose first run read nothing of the store subscribes the profile it reads later', async () => {
    const { client } = storeOver({});
    const badge = mount(ProfileBadge);
    await nextTick();
    expect(client.profileSubscribes).toEqual([]);
    const id = crypto.randomUUID();
    profileId.value = id;
    await vi.waitFor(() => expect(client.profileSubscribes.map((s) => s.profileId), 'the profile read later is subscribed').toContain(id));
    badge.unmount();
    await vi.waitFor(() => expect(client.profileUnsubscribes.map((s) => s.profileId), 'the badge\'s profile is let go').toContain(id));
  });

  // Mutation: in `trackRead`, return where a subscriber's read finds no owner → the inner computed,
  // not yet linked to the outer one on its first run, subscribes nothing.
  it('a computed first run inside another computed\'s re-run subscribes what it reads', async () => {
    const id = crypto.randomUUID();
    const { client } = storeOver({});
    selected.value = id;
    const list = mount(DetailThroughList);
    await nextTick();
    expect(rids(client.subscribes)).toEqual([]);
    listShown.value = true;
    await vi.waitFor(() => expect(rids(client.subscribes), 'what the inner computed reads is subscribed').toEqual([id]));
    list.unmount();
    await vi.waitFor(() => expect(rids(client.unsubscribes), 'the list\'s end lets it go').toEqual([id]));
  });

  // Mutation: in `trackRead`, subscribe a read that no scope owns → reading `second` after the
  // unmount subscribes it.
  it('a computed that outlives its component subscribes nothing once the component is gone', async () => {
    const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
    const { store, client } = storeOver({ [first]: todo('first') });
    outside.computed = computed(() => store.resources.Todo[selected.value]);
    const app = mount(ShowsShared);
    await vi.waitFor(() => expect(rids(client.subscribes)).toContain(first));
    expect(app.host.querySelector('[data-testid="shared"]')?.textContent).toBe('first');
    app.unmount();
    await vi.waitFor(() => expect(rids(client.unsubscribes)).toContain(first));
    selected.value = second;
    expect(outside.computed.value, 'the store holds no second entry').toBeUndefined();
    expect(rids(client.subscribes), 'the read under no owner subscribes nothing').not.toContain(second);
  });
});
