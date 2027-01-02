/**
 * What each construct `container/compiler/vapor-check.ts` refuses does on the pinned Vue, measured
 * in a browser with the check turned off. The project compiles every `.vue` under `vapor/` as Vapor
 * (`features.vapor` in `vitest.config.js`), and each fixture is mounted in an app of its own, by
 * `createVaporApp`, as Studio mounts its pages. Beside each construct is its control: the form the
 * refusal's message says to write, seen to work.
 *
 * This is Vue's development build, which the dev server and every `/live` scenario run. Where a
 * construct throws here, the production build that `vite build` makes mounts it and draws nothing,
 * with no error: an Options API child, a `lucide-vue-next` icon, and `createApp`.
 *
 * In the `chromium` project because the question is what a real browser holds after a mount: jsdom
 * implements no layout and would answer a different question. The tests need no running system, and
 * use the project only for its browser and its compiler.
 *
 * A construct that starts working on a later Vue turns its test red, and its refusal then leaves
 * the check.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, createVaporApp, nextTick } from 'vue';
import HookControl from './vapor/HookControl.vue';
import Instance from './vapor/Instance.vue';
import LucideIcon from './vapor/LucideIcon.vue';
import OptionsApi from './vapor/OptionsApi.vue';
import OptionsHolder from './vapor/OptionsHolder.vue';
import ScopeControl from './vapor/ScopeControl.vue';
import SetupControl from './vapor/SetupControl.vue';
import VMemo from './vapor/VMemo.vue';
import VMemoControl from './vapor/VMemoControl.vue';
import VueMounted from './vapor/VueMounted.vue';
import { instanceSeen, memoKey, mountedCounts, resetState, scopeSeen, shown, tick } from './vapor/state';

const mounted: { unmount(): void; host: HTMLElement }[] = [];
afterEach(() => {
  for (const m of mounted.splice(0)) {
    try { m.unmount(); } catch { /* a mount that threw has nothing to take down */ }
    m.host.remove();
  }
  resetState();
});

/**
 * Mounts `component` in a host of its own, by selector as `main.ts` does, and returns the host. The
 * selector also keeps the Workers `Element` type this package's `tsc` sees out of the call.
 */
function mount(component: typeof SetupControl, create: 'vapor' | 'vdom' = 'vapor', host = mountInto()): HTMLElement {
  const app = create === 'vapor' ? createVaporApp(component) : createApp(component);
  mounted.push({ unmount: () => app.unmount(), host });
  app.mount(`#${host.id}`);
  return host;
}

let hosts = 0;
/** A host of its own, appended to the page. */
function mountInto(): HTMLElement {
  const host = document.createElement('div');
  host.id = `host-${++hosts}`;
  document.body.appendChild(host);
  return host;
}

const byTestId = (id: string): HTMLElement | null => document.querySelector(`[data-testid="${id}"]`);

describe('a plain <script> component, in a pure Vapor app', () => {
  // Mutation: give OptionsApi.vue a `<script setup>` with `const n = ref(1)` → both mounts draw it.
  it('throws at mount as a child, and the control draws', () => {
    expect(() => mount(OptionsHolder), 'an Options API child throws at mount').toThrow(TypeError);
    expect(byTestId('options-api')).toBeNull();
    mount(SetupControl);
    expect(byTestId('setup-control')!.textContent).toBe('1');
  });

  it('throws at mount as the root', () => {
    expect(() => mount(OptionsApi), 'an Options API root throws at mount').toThrow(TypeError);
    expect(byTestId('options-api')).toBeNull();
  });
});

describe('v-memo', () => {
  // Mutation: show `{{ 0 }}` in VMemo.vue's span, as a subtree that did not re-render would → reds.
  // On a Vue that honours v-memo, `memo-shown` keeps showing 0 the same way.
  it('is ignored: the subtree re-renders though the memo key did not change', async () => {
    mount(VMemo);
    mount(VMemoControl);
    shown.value = 1;
    await nextTick();
    expect(memoKey.value).toBe(0);
    expect(byTestId('memo-shown')!.textContent, 'the memoized subtree shows the new value').toBe('1');
    expect(byTestId('memo-control')!.textContent).toBe('1');
  });
});

describe('@vue: lifecycle events', () => {
  // Mutation: remove `ref="el"` from HookControl.vue → the hook's count stays 0.
  it('never fire on an element, fire on a component, and the hook control fires', async () => {
    mount(VueMounted);
    mount(HookControl);
    await nextTick();
    expect(byTestId('mounted-element')).not.toBeNull();
    expect(mountedCounts, 'each mount counted').toEqual({ element: 0, component: 1, hook: 1 });
  });
});

describe('getCurrentInstance()', () => {
  // Mutation: read getCurrentScope() in Instance.vue in place of getCurrentInstance() → setup reads true.
  it('returns null in setup, in a hook and in an update, and getCurrentScope() does not', async () => {
    mount(Instance);
    mount(ScopeControl);
    await nextTick();
    tick.value = 1;
    await nextTick();
    expect(byTestId('instance')!.textContent).toBe('1');
    expect(instanceSeen, 'where an instance was seen').toEqual({ setup: false, mounted: false, rerender: [false, false] });
    expect(scopeSeen.setup, 'getCurrentScope() in setup').toBe(true);
  });
});

describe('an icon from lucide-vue-next', () => {
  // The control, `~icons/lucide/house`, is Studio's own Home icon, asserted by a /live scenario:
  // the icon plugin joins `apps/nebula-studio-ui` and not this project.
  // Mutation: replace `<House class="size-4" />` with an inline `<svg>` → the mount draws it.
  it('throws at mount, and draws no <svg>', () => {
    let host: HTMLElement | undefined;
    expect(() => { host = mountInto(); mount(LucideIcon, 'vapor', host); }, 'a lucide-vue-next icon throws at mount').toThrow(TypeError);
    expect(host!.querySelector('svg')).toBeNull();
  });
});

describe('createApp', () => {
  // Mutation: mount with 'vapor' in place of 'vdom' → the first mount draws the paragraph.
  it('throws at mount on a Vapor-compiled component, and createVaporApp draws it', () => {
    expect(() => mount(SetupControl, 'vdom'), 'createApp throws at mount').toThrow(TypeError);
    expect(byTestId('setup-control')).toBeNull();
    mount(SetupControl);
    expect(byTestId('setup-control')!.textContent).toBe('1');
  });
});
