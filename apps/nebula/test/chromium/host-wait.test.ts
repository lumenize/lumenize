/**
 * `HostWait.vue` draws its wait while a new app's host does not answer, counts the seconds, and
 * takes the wait down and stops probing when its page unmounts it.
 *
 * A component test, because no running system can make the wait show locally: the local stack's
 * `http` hosts answer the first probe, so the component leaves at once and draws nothing. Deployed,
 * `studio-overlays-by-url` sees it only while a certificate is being issued. Here the host is a
 * `.invalid` name, which never resolves (RFC 6761), so every probe misses and the wait stays up.
 *
 * In the `chromium` project for its real browser, whose `fetch` fails the probe as a person's
 * browser would. The project compiles every `.vue` file as Vapor, so the component is mounted by
 * `createVaporApp`, as our pages mount theirs.
 *
 * The component's move to the host runs for real, and a `navigate` listener cancels it. A move
 * that went through would take the test's own frame away, and the suite sets
 * `dangerouslyIgnoreUnhandledErrors`, so vitest would report the dead run as passed: a component
 * that left at once, never drawing its wait, passed this file that way. The listener records each
 * move, and the test asserts there is none while the host does not answer. `vi.mock` of
 * `view-state` takes no effect here, since the module sits outside this package's root.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createVaporApp } from 'vue';
import HostWait from '../../../nebula-studio-ui/src/HostWait.vue';

/** The Navigation API's `navigate` event, which this package's DOM types do not declare. */
type NavigateEvent = Event & { destination: { url: string } };
const navigation = (globalThis as unknown as { navigation: EventTarget }).navigation;

/** Each move the component tried, cancelled so the frame stays. */
const left: string[] = [];
const keepFrame = (e: Event): void => {
  left.push((e as NavigateEvent).destination.url);
  e.preventDefault();
};

const hosts: HTMLElement[] = [];
beforeEach(() => navigation.addEventListener('navigate', keepFrame));
afterEach(() => {
  navigation.removeEventListener('navigate', keepFrame);
  left.length = 0;
  for (const h of hosts.splice(0)) h.remove();
  vi.restoreAllMocks();
});

/** Mounts a `HostWait` for `url` in a host of its own, by selector as our pages mount theirs. */
function mountWait(url: string): { host: HTMLElement; unmount(): void } {
  const host = document.createElement('div');
  host.id = `host-wait-${hosts.length}`;
  document.body.appendChild(host);
  hosts.push(host);
  const app = createVaporApp(HostWait, { url });
  app.mount(`#${host.id}`);
  return { host, unmount: () => app.unmount() };
}

/** The seconds a mounted wait shows. */
const secondsIn = (host: HTMLElement): number =>
  Number(host.querySelector('[data-testid="host-wait-seconds"]')?.textContent?.replace(/\D/g, '') ?? '0');

describe('HostWait.vue', () => {
  // Mutation: replace the template's `<dialog>` root with a comment → the dialog never shows.
  it('draws the wait with the host and a rising count, and goes and stops probing when unmounted', async () => {
    const probes = (name: string) => fetchSpy.mock.calls.filter(([input]) => String(input).includes(name)).length;
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { host, unmount } = mountWait('https://waiting.invalid/app');

    const dialog = (): HTMLElement | null => host.querySelector('[data-testid="host-wait"]');
    await vi.waitFor(() => expect(dialog(), 'the wait shows once the first probe misses').not.toBeNull(), { timeout: 10_000 });
    expect(dialog()!.checkVisibility(), 'the wait is drawn, not only attached').toBe(true);
    expect(dialog()!.textContent).toContain('waiting.invalid');
    expect(left, 'nothing leaves while the host does not answer').toEqual([]);
    await vi.waitFor(() => expect(secondsIn(host), 'the count rises each second').toBeGreaterThanOrEqual(1), { timeout: 5_000 });
    await vi.waitFor(() => expect(probes('waiting.invalid'), 'the host is probed again while it does not answer').toBeGreaterThanOrEqual(2), { timeout: 10_000 });

    unmount();
    expect(dialog(), 'unmounting takes the wait down').toBeNull();
    // An absence has no change to wait on, so a second wait is the clock: once its count reaches
    // 3, more than a probe interval (2 s) has passed since the unmount, and a loop the unmount
    // failed to stop would have probed again.
    const after = probes('waiting.invalid');
    const clock = mountWait('https://clock.invalid/app');
    await vi.waitFor(() => expect(secondsIn(clock.host)).toBeGreaterThanOrEqual(3), { timeout: 10_000 });
    clock.unmount();
    expect(probes('waiting.invalid'), 'unmounting stops the probes').toBe(after);
  });
});
