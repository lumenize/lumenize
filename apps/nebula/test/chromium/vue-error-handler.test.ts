/**
 * Vue hands an app's `errorHandler` a throw in a Vapor component's render, at first render and in an
 * update, and a second app mounted beside the first keeps its content. An install function sets that
 * handler on every page with a store and mounts the toast list as an app of its own, so both rest on
 * this.
 *
 * In the `chromium` project because it measures Vue's runtime in a real browser, and no page of ours
 * throws on purpose. The project compiles every `.vue` under `vapor/` as Vapor. A run of the project
 * after a Vue bump measures it again.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createVaporApp, nextTick } from 'vue';
import Survivor from './vapor/Survivor.vue';
import ThrowsAtRender from './vapor/ThrowsAtRender.vue';
import ThrowsOnUpdate from './vapor/ThrowsOnUpdate.vue';
import { breakIt, renderError, updateError } from './vapor/error-state';

type VaporApp = ReturnType<typeof createVaporApp>;
const mounted: { app: VaporApp; host: HTMLElement }[] = [];
/** Errors that reached the window, which is what Playwright reports as a `pageerror`. */
const escaped: unknown[] = [];
const onError = (e: ErrorEvent) => { escaped.push(e.error); e.preventDefault(); };
const onRejection = (e: PromiseRejectionEvent) => { escaped.push(e.reason); e.preventDefault(); };
window.addEventListener('error', onError);
window.addEventListener('unhandledrejection', onRejection);

afterEach(() => {
  for (const m of mounted.splice(0)) {
    try { m.app.unmount(); } catch { /* a mount that threw has nothing to take down */ }
    m.host.remove();
  }
  breakIt.value = false;
  escaped.length = 0;
  vi.restoreAllMocks();
});

let hosts = 0;
/** Mounts `component` as an app of its own in a fresh host, as our pages mount theirs. */
function mount(component: typeof Survivor, handler?: (err: unknown) => void): { app: VaporApp; host: HTMLElement } {
  const host = document.createElement('div');
  host.id = `err-host-${++hosts}`;
  document.body.appendChild(host);
  const app = createVaporApp(component);
  if (handler) app.config.errorHandler = handler;
  const m = { app, host };
  mounted.push(m);
  try { app.mount(`#${host.id}`); } catch { /* the control's first render throws through the mount */ }
  return m;
}

const settle = () => new Promise((r) => setTimeout(r, 50));
const survivorShown = () => document.querySelector('[data-testid="survivor"]')?.textContent === 'still here';

describe('a Vapor app\'s errorHandler', () => {
  // Mutation: drop the line that sets the handler in `mount` (pass no handler) → `calls` stays empty.
  it('hears a throw in a first render and one in an update, and nothing escapes past it', async () => {
    const calls: unknown[] = [];
    const handler = (err: unknown) => { calls.push(err); };
    mount(Survivor);
    mount(ThrowsAtRender, handler);
    mount(ThrowsOnUpdate, handler);
    await settle();
    expect(calls, 'the first render\'s throw reaches the handler').toEqual([renderError]);
    expect(survivorShown(), 'the second app still shows after the first throw').toBe(true);
    expect(document.querySelector('[data-testid="throws-on-update"]')?.textContent).toBe('fine');

    // Mutation: leave `breakIt` false → nothing throws, and the handler hears only the first throw.
    breakIt.value = true;
    await nextTick();
    await settle();
    expect(calls, 'the update\'s throw reaches the handler, once').toEqual([renderError, updateError]);
    expect(escaped, 'no Error reached the window').toEqual([]);
    expect(survivorShown(), 'the second app still shows after the update\'s throw').toBe(true);
  });

  // The throws are real: with no handler, Vue's development build names each as unhandled.
  it('with no handler set, Vue reports both throws as unhandled', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mount(ThrowsAtRender);
    mount(ThrowsOnUpdate);
    breakIt.value = true;
    // With no handler, Vue's development build throws the update's Error out of its flush.
    await nextTick().catch(() => {});
    await settle();
    const unhandled = warn.mock.calls.map((c) => String(c[0])).filter((line) => line.startsWith('[Vue warn]: Unhandled error during execution of'));
    expect(unhandled.length, 'Vue warns once for each throw').toBe(2);
  });
});
