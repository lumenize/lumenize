/**
 * What a wait for a new app's host draws: the count while the host does not answer, and what it says
 * once ten minutes have passed. `HostWait.vue` and `SetupPage.vue` both draw one.
 *
 * Component tests, because no running system can make either show on demand. The local stack's `http`
 * hosts answer every probe, so `waiting-page` fails a page's requests to make a wait, and even there
 * nobody can wait ten minutes. The first test's host is a `.invalid` name, which never resolves
 * (RFC 6761), so its probes miss for real. The others move the clock and script `fetch`.
 *
 * In the `chromium` project for its real browser, whose `fetch` fails the probe as a person's
 * browser would.
 *
 * The component's move to the host runs for real, and the project's setup (`page-moves.ts`) cancels
 * it, since a move that went through would take the test's own frame away and pass the run. The
 * test asserts there is none while the host does not answer. `vi.mock` of `view-state` takes no
 * effect here, since the module sits outside this package's root.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LUMENIZE_ORIGIN_META } from '@lumenize/mesh/client';
import { mountAsApp, unmountAll } from './mount-as-app';
import { takeMoves } from './page-moves';

// `view-state` reads the deployment's origin from the page's meta as it loads, and the setup page
// spells its app's host from it, so the meta goes on the page before either component is loaded.
const meta = document.createElement('meta');
meta.name = LUMENIZE_ORIGIN_META;
meta.content = 'https://lumenize.dev';
document.head.appendChild(meta);
const { default: HostWait } = await import('../../../nebula-studio-ui/src/HostWait.vue');
const { default: SetupPage } = await import('../../../nebula-studio-ui/src/SetupPage.vue');
const { scopeUrl } = await import('../../../nebula-studio-ui/src/view-state');

afterEach(() => {
  unmountAll();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const mountWait = (url: string) => mountAsApp(HostWait, { props: { url } });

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
    expect(takeMoves(), 'nothing leaves while the host does not answer').toEqual([]);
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

/** The page an app `crm` of `acme` is waited for on, for a viewer who may write nothing. Vapor calls
 *  a prop that is a function to get its value, so each function here is handed over by one. */
const setupProps = {
  account: 'acme', app: 'crm', apps: [{ scope: 'acme.crm' }], dominion: false, formOpen: false,
  upload: () => async () => '', heldName: () => async () => undefined,
  changeAbout: () => async () => {}, saveAbout: () => async () => {}, saveProfile: () => async () => {},
};
const TEN_MINUTES = 10 * 60_000;

describe.each([
  { wait: 'HostWait.vue', mountIt: () => mountWait(scopeUrl('acme.crm')), open: 'host-wait-open' },
  { wait: 'SetupPage.vue', mountIt: () => mountAsApp(SetupPage, { props: setupProps }), open: 'setup-open' },
])('$wait, past ten minutes', ({ mountIt, open }) => {
  it('says the setup has gone wrong and where to write, keeps asking, and opens only when pressed', async () => {
    // The timers a wait uses, and nothing the browser or the runner needs.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    let up = false;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      if (!up) throw new TypeError('Failed to fetch');
      return new Response();
    });
    const { host } = mountIt();
    const shown = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);

    await vi.advanceTimersByTimeAsync(TEN_MINUTES - 1000);
    expect(secondsIn(host), 'until then it counts').toBeGreaterThan(590);
    expect(shown('host-wait-overdue'), 'and says nothing is wrong').toBeNull();

    await vi.advanceTimersByTimeAsync(1000);
    expect(shown('host-wait-overdue')?.checkVisibility(), 'at ten minutes it says so').toBe(true);
    expect(shown('host-wait-overdue')!.querySelector('a')?.href, 'and where to write').toBe('mailto:support@lumenize.io');
    expect(shown('host-wait-seconds'), 'in place of the count').toBeNull();

    const asked = fetchSpy.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetchSpy.mock.calls.length, 'it goes on asking').toBeGreaterThan(asked);

    up = true;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(takeMoves(), 'a late answer moves nobody').toEqual([]);
    expect(shown('host-wait-overdue'), 'nothing is wrong any more').toBeNull();
    shown(open)!.click();
    expect(takeMoves(), 'the press does').toEqual([scopeUrl('acme.crm')]);
  });
});

describe('HostWait.vue, for someone with a setup page', () => {
  it('leaves for that page at the first miss, showing no wait of its own', async () => {
    const setupUrl = scopeUrl('acme', { page: 'setup', app: 'crm' });
    const { host } = mountAsApp(HostWait, { props: { url: 'https://waiting.invalid/', setupUrl } });
    const moves: string[] = [];
    await vi.waitFor(() => { moves.push(...takeMoves()); expect(moves).toEqual([setupUrl]); }, { timeout: 10_000 });
    expect(host.querySelector('dialog'), 'and it draws nothing').toBeNull();
  });
});
