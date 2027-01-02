/**
 * A component's `computed()` or `watch` getter over the store that switches ids must subscribe the
 * new id, and the component's unmount must release it.
 *
 * Vue re-runs a computed's getter during the render's dirty check, and a watcher's from the
 * scheduler, where neither an effect scope nor a component instance is active. Every scope that owns
 * the running subscriber then holds the read. These run in jsdom with a real Vue because the defect is
 * in when Vue runs the getter, which no running system can be steered into more directly than a
 * mounted component; `absent-read-is-null` drives the store's reads against a real Galaxy. A generated
 * app runs on Vapor, so `test/chromium/store-getter-switch.test.ts` runs the same cases under
 * `createVaporApp` in a real browser.
 */
import { describe, it, expect, vi } from 'vitest';
import { setupVueStore, loadVue } from './vue-harness';

const todo = (title: string) => ({ value: { title }, meta: { validFrom: 'e0' } });

/** Mount a pane whose getter reads `store.resources.Todo[selectedId]`, through a computed or a watch. */
async function mountPane(through: 'computed' | 'watch', held: Record<string, unknown>) {
  const { store, client } = setupVueStore({ initialState: { resources: { Todo: held } } });
  const Vue = await loadVue();
  const { createApp, computed, ref, watch } = Vue;
  const [first] = Object.keys(held);
  const selectedId = ref(first);
  const seen: unknown[] = [];
  document.body.innerHTML = `<div id="app"><todo-pane /></div>`;
  const TodoPane = {
    name: 'TodoPane',
    template: through === 'computed' ? `<span class="title">{{ todo?.value?.title ?? '...' }}</span>` : `<span />`,
    setup() {
      if (through === 'watch') {
        watch(() => store.resources.Todo[selectedId.value], (v: unknown) => { seen.push(v); }, { immediate: true });
        return {};
      }
      return { todo: computed(() => store.resources.Todo[selectedId.value]) };
    },
  };
  const app = createApp({ setup() { return {}; } });
  app.component('TodoPane', TodoPane);
  app.mount('#app');
  await vi.waitFor(() => expect(client.subscribes.map((s) => s.rid)).toContain(first));
  return { client, app, selectedId, seen, nextTick: Vue.nextTick };
}

describe('a component getter that switches ids', () => {
  it('a computed subscribes an id the store never held', async () => {
    const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
    const { client, app, selectedId, nextTick } = await mountPane('computed', { [first]: todo('first') });
    expect(document.querySelector('.title')?.textContent).toBe('first');
    selectedId.value = second;
    await nextTick();
    await vi.waitFor(() => expect(client.subscribes.map((s) => s.rid)).toContain(second));
    app.unmount();
  });

  it('a computed subscribes an id the store holds and nothing subscribed', async () => {
    const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
    const { client, app, selectedId, nextTick } = await mountPane('computed', { [first]: todo('first'), [second]: todo('second') });
    expect(client.subscribes.map((s) => s.rid)).not.toContain(second);
    selectedId.value = second;
    await nextTick();
    await vi.waitFor(() => expect(document.querySelector('.title')?.textContent).toBe('second'));
    await vi.waitFor(() => expect(client.subscribes.map((s) => s.rid)).toContain(second));
    app.unmount();
  });

  it('a watch getter subscribes the id it switches to', async () => {
    const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
    const { client, app, selectedId, seen, nextTick } = await mountPane('watch', { [first]: todo('first') });
    selectedId.value = second;
    await nextTick();
    await vi.waitFor(() => expect(seen.length).toBe(2));
    await vi.waitFor(() => expect(client.subscribes.map((s) => s.rid)).toContain(second));
    app.unmount();
  });

  // The page stays up and only the pane goes, so a read held by the page's own scope would stay.
  it('the pane\'s unmount releases the id its computed switched to, while the page stays', async () => {
    const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
    const { store, client } = setupVueStore({ initialState: { resources: { Todo: { [first]: todo('first') } } } });
    const Vue = await loadVue();
    const selectedId = Vue.ref(first);
    const showPane = Vue.ref(true);
    document.body.innerHTML = `<div id="app"><todo-pane v-if="showPane"></todo-pane></div>`;
    const app = Vue.createApp({ setup: () => ({ showPane }) });
    app.component('TodoPane', {
      template: `<span>{{ todo?.value?.title }}</span>`,
      setup: () => ({ todo: Vue.computed(() => store.resources.Todo[selectedId.value]) }),
    });
    app.mount('#app');
    await vi.waitFor(() => expect(client.subscribes.map((s) => s.rid)).toContain(first));
    selectedId.value = second;
    await Vue.nextTick();
    await vi.waitFor(() => expect(client.subscribes.map((s) => s.rid)).toContain(second));
    showPane.value = false;
    // The harness's grace is 100 ms.
    await vi.waitFor(() => expect(client.unsubscribes.map((s) => s.rid)).toEqual(expect.arrayContaining([first, second])));
    app.unmount();
  });

  // Each pane's scope holds the read, so hiding either pane leaves the other's subscription. The
  // in-DOM template closes each tag, since a self-closed one would nest the second pane in the first.
  // In the third case the page re-renders the left pane with a new prop in the same tick as the
  // switch, so the computed runs inside that pane's render rather than in a dirty check.
  it.each([
    ['left', false], ['right', false], ['left', true],
  ] as const)('a computed two panes show stays subscribed when the %s pane goes (re-rendered by its page: %s)', async (gone, rerendered) => {
    const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
    const { store, client } = setupVueStore({ initialState: { resources: { Todo: { [first]: todo('first') } } } });
    const Vue = await loadVue();
    const selectedId = Vue.ref(first);
    const shown = { left: Vue.ref(true), right: Vue.ref(true) };
    const tick = Vue.ref(0);
    const shared = Vue.computed(() => store.resources.Todo[selectedId.value]);
    document.body.innerHTML = `<div id="app"><todo-pane v-if="left" :tick="tick"></todo-pane><todo-pane v-if="right"></todo-pane></div>`;
    const app = Vue.createApp({ setup: () => ({ left: shown.left, right: shown.right, tick }) });
    app.component('TodoPane', { props: ['tick'], template: `<span>{{ tick }} {{ shared?.value?.title }}</span>`, setup: () => ({ shared }) });
    app.mount('#app');
    await vi.waitFor(() => expect(client.subscribes.map((s) => s.rid)).toContain(first));
    if (rerendered) tick.value++;
    selectedId.value = second;
    await Vue.nextTick();
    await vi.waitFor(() => expect(client.subscribes.map((s) => s.rid)).toContain(second));
    shown[gone as 'left' | 'right'].value = false;
    await Vue.nextTick();
    // Past the harness's 100 ms grace, the pane still shown keeps the id.
    await new Promise((r) => setTimeout(r, 300));
    expect(client.unsubscribes.map((s) => s.rid)).not.toContain(second);
    app.unmount();
  });

  // Vapor nests a `v-if` branch's scope in its component's, and a branch that goes must release
  // what it read while the component stays.
  it('a read in a nested scope is released when that scope stops, while its parent stays', async () => {
    const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
    const { store, client } = setupVueStore({ initialState: { resources: { Todo: { [first]: todo('first') } } } });
    const Vue = await loadVue();
    const selectedId = Vue.ref(first);
    const component = Vue.effectScope();
    const branch = component.run(() => Vue.effectScope())!;
    branch.run(() => { Vue.effect(() => { void store.resources.Todo[selectedId.value]; }); });
    await vi.waitFor(() => expect(client.subscribes.map((s) => s.rid)).toContain(first));
    // The effect re-runs at once, outside any scope.
    selectedId.value = second;
    await vi.waitFor(() => expect(client.subscribes.map((s) => s.rid)).toContain(second));
    branch.stop();
    await vi.waitFor(() => expect(client.unsubscribes.map((s) => s.rid)).toEqual(expect.arrayContaining([first, second])));
    component.stop();
  });

  // Studio's `myProfile`: its first run reads no store path, since the client is not there yet, so
  // the store saw this computed under no scope before its first read of the profile.
  it('a computed whose first run read nothing of the store subscribes the profile it reads later', async () => {
    const { store, client } = setupVueStore();
    const Vue = await loadVue();
    const profileId = Vue.ref(undefined as string | undefined);
    document.body.innerHTML = `<div id="app"><me-badge /></div>`;
    const MeBadge = {
      name: 'MeBadge',
      template: `<span class="me">{{ mine?.name ?? '...' }}</span>`,
      setup() {
        const mine = Vue.computed(() => (profileId.value ? store.lmz.profiles[profileId.value]?.value : undefined));
        return { mine };
      },
    };
    const app = Vue.createApp({ setup() { return {}; } });
    app.component('MeBadge', MeBadge);
    app.mount('#app');
    await Vue.nextTick();
    expect(client.profileSubscribes).toEqual([]);
    const id = crypto.randomUUID();
    profileId.value = id;
    await Vue.nextTick();
    await vi.waitFor(() => expect(client.profileSubscribes.map((s) => s.profileId)).toContain(id));
    app.unmount();
    await vi.waitFor(() => expect(client.profileUnsubscribes.map((s) => s.profileId)).toContain(id));
  });

  // Studio's thread: a computed that lists the posts read each turn's summary through another
  // computed, whose first run waited for the first post. Vue links a computed to what reads it only
  // once its first run ends, so the read is held a microtask later, by whatever reads it then.
  // Mutation: return where `trackRead` finds no owner, without queueing the read → nothing subscribes.
  it.each(['a watch', 'a template'])('a computed first run inside another computed\'s re-run subscribes what it reads, when %s reads the outer one', async (through) => {
    const id = crypto.randomUUID();
    const { store, client } = setupVueStore();
    const Vue = await loadVue();
    const shown = Vue.ref(false);
    document.body.innerHTML = `<div id="app"><todo-pane /></div>`;
    const TodoPane = {
      name: 'TodoPane',
      template: through === 'a template' ? `<span class="title">{{ outer }}</span>` : `<span />`,
      setup() {
        const inner = Vue.computed(() => store.resources.Todo[id]?.value?.title);
        const outer = Vue.computed(() => (shown.value ? inner.value : 'nothing yet'));
        if (through === 'a watch') Vue.watch(outer, () => {});
        return { outer };
      },
    };
    const app = Vue.createApp({ setup() { return {}; } });
    app.component('TodoPane', TodoPane);
    app.mount('#app');
    await Vue.nextTick();
    expect(client.subscribes).toEqual([]);
    shown.value = true;
    await vi.waitFor(() => expect(client.subscribes.map((s) => s.rid)).toEqual([id]));
    // Held as any read is: the component's end lets it go.
    app.unmount();
    await vi.waitFor(() => expect(client.unsubscribes.map((s) => s.rid)).toEqual([id]));
  });

  it('a computed first run by no component subscribes nothing', async () => {
    const { store, client } = setupVueStore();
    const Vue = await loadVue();
    const alone = Vue.computed(() => store.resources.Todo[crypto.randomUUID()]);
    expect(alone.value).toBeUndefined();
    await Vue.nextTick();
    expect(client.subscribes).toEqual([]);
  });

  it('a computed that outlives its component subscribes nothing once the component is gone', async () => {
    const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
    const { store, client } = setupVueStore({ initialState: { resources: { Todo: { [first]: todo('first') } } } });
    const Vue = await loadVue();
    const selectedId = Vue.ref(first);
    // Made outside any component, as a module of the app's would make it.
    const shared = Vue.computed(() => store.resources.Todo[selectedId.value]);
    document.body.innerHTML = `<div id="app"><todo-pane /></div>`;
    const app = Vue.createApp({ setup() { return {}; } });
    app.component('TodoPane', { template: `<span>{{ shared?.value?.title }}</span>`, setup: () => ({ shared }) });
    app.mount('#app');
    await vi.waitFor(() => expect(client.subscribes.map((s) => s.rid)).toContain(first));
    app.unmount();
    await vi.waitFor(() => expect(client.unsubscribes.map((s) => s.rid)).toContain(first));
    selectedId.value = second;
    expect(shared.value).toBeUndefined();
    expect(client.subscribes.map((s) => s.rid)).not.toContain(second);
  });
});
