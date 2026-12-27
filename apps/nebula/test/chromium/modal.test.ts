/**
 * coding-your-ui.md § Modal — the component the section shows, `modal/DealDetail.vue`, which the
 * section's block matches whole, mounted in real chromium with `?deal=42` in the URL. Escape closes
 * it and takes the parameter out of the URL, and so does its Close button. Back takes it away with no
 * `close`. Its heading names it, and focus goes back to what had it before.
 *
 * In the `chromium` project because Escape reaches a `<dialog>` only in a real browser, and only
 * when `showModal()` opened it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { page as screen, userEvent } from '@vitest/browser/context';
import { createVaporApp } from 'vue';
import DealDetail from './modal/DealDetail.vue';

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const c of cleanups.splice(0).reverse()) c();
});

function mountWithDeal(): void {
  const start = new URL(location.href);
  start.searchParams.set('deal', '42');
  history.replaceState(null, '', start);
  const host = document.createElement('div');
  host.id = `deal-${crypto.randomUUID()}`;
  document.body.appendChild(host);
  const app = createVaporApp(DealDetail);
  app.mount(`#${host.id}`);
  cleanups.push(() => { app.unmount(); host.remove(); });
}

const dialog = () => document.querySelector('dialog');

describe('coding-your-ui § Modal', () => {
  it('opens with showModal while the URL names a deal, and Escape closes it and takes the deal out of the URL', async () => {
    mountWithDeal();
    await vi.waitFor(() => expect(dialog()?.matches(':modal'), 'the Modal, opened by showModal()').toBe(true));
    await userEvent.keyboard('{Escape}');
    await vi.waitFor(() => expect(dialog(), 'the Modal, after Escape').toBeNull());
    expect(new URLSearchParams(location.search).get('deal'), 'the URL after Escape').toBeNull();
  });

  it('its Close button closes it the same way', async () => {
    mountWithDeal();
    await vi.waitFor(() => expect(dialog()?.matches(':modal'), 'the Modal, opened by showModal()').toBe(true));
    dialog()!.querySelector('button')!.click();
    await vi.waitFor(() => expect(dialog(), 'the Modal, after Close').toBeNull());
    expect(new URLSearchParams(location.search).get('deal'), 'the URL after Close').toBeNull();
  });

  // MUTATION: take the `aria-labelledby` off the example, and a screen reader says "dialog" and no more.
  it('is named by its heading', async () => {
    mountWithDeal();
    await expect.element(screen.getByRole('dialog', { name: 'Deal 42', exact: true })).toBeVisible();
  });

  // MUTATIONS: let the page take the dialog away while it is open, and focus falls to the page. Close
  // it so that the component still emits, and Back pushes an entry of its own.
  it('gives focus back when Back takes it away, and fires no close', async () => {
    const opener = document.createElement('button');
    opener.textContent = 'Deal 42';
    document.body.appendChild(opener);
    cleanups.push(() => opener.remove());
    opener.focus();
    mountWithDeal();
    await vi.waitFor(() => expect(dialog()?.contains(document.activeElement), 'focus, inside the Modal').toBe(true));
    const pushed = vi.spyOn(history, 'pushState');
    cleanups.push(() => pushed.mockRestore());

    const without = new URL(location.href);
    without.searchParams.delete('deal');
    history.replaceState(null, '', without);
    dispatchEvent(new PopStateEvent('popstate'));
    await vi.waitFor(() => expect(dialog(), 'the Modal, after Back').toBeNull());
    expect(document.activeElement, 'focus, after Back').toBe(opener);
    // The browser fires a dialog's `close` in a task of its own.
    await new Promise((later) => setTimeout(later, 50));
    expect(pushed, 'what the close handler does').not.toHaveBeenCalled();
  });
});
