/**
 * `MessageInput` from the keyboard and to a screen reader: where focus is after a send and after a
 * file is removed, what a failed upload announces, and what the text box is called.
 *
 * In the `chromium` project because a browser moves focus itself when what holds it is disabled or
 * taken away, and jsdom does not. Each upload is answered by the test, so one can be held while the
 * page looks at the box.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page as screen, userEvent } from '@vitest/browser/context';
import { ref } from 'vue';
import { createLumenizeUi, MessageInput } from '@lumenize/ui';
import { type FactoryResult, type _File } from '@lumenize/resources/frontend';
import { bootstrapFactory } from './factory-harness';
import { mountAsApp, unmountAll } from './mount-as-app';

let page: FactoryResult;
let form: HTMLFormElement;
const sent = vi.fn<(message: { text: string; attachments: _File[] }) => void>();
const upload = vi.fn<(file: Blob & { name?: string }) => Promise<_File>>();
/** The page's own lock, as Studio sets it while it writes the post. */
const busy = ref(false);

beforeEach(async () => {
  page = bootstrapFactory();
  await page.ready;
  vi.spyOn(page.client.resources.files, 'upload').mockImplementation(upload);
  upload.mockImplementation(async (file) => ({ id: crypto.randomUUID(), name: file.name, type: file.type, size: file.size }) as unknown as _File);
  busy.value = false;
  sent.mockReset();
  const { host } = mountAsApp(MessageInput, {
    plugin: createLumenizeUi({ store: page.store }),
    props: { nodeId: 'a-node', onSend: sent, $: [() => ({ disabled: busy.value })] },
  });
  form = host.querySelector('form')!;
});
afterEach(async () => {
  vi.restoreAllMocks();
  upload.mockReset();
  unmountAll();
  document.getElementById('lumenize-ui')?.remove();
  await page.dispose();
});

const box = () => form.querySelector('textarea')!;
const part = (testId: string) => form.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
const removeButton = (name: string) => form.querySelector<HTMLButtonElement>(`button[aria-label="Remove ${name}"]`);
/** Two frames, by when a browser has taken focus from an element that can no longer hold it. */
const settled = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

async function attach(...names: string[]): Promise<void> {
  const data = new DataTransfer();
  for (const name of names) data.items.add(new File(['x'], name, { type: 'text/plain' }));
  const picker = part('attach-input') as HTMLInputElement;
  picker.files = data.files;
  picker.dispatchEvent(new Event('change'));
  await vi.waitFor(() => { for (const name of names) expect(removeButton(name), `the chip of ${name}`).not.toBeNull(); });
}

describe('focus in MessageInput', () => {
  // MUTATION: disable the box while it sends, or while the page is busy, and the browser takes its focus.
  it('stays in the text box while a send waits for its upload, and after it', async () => {
    let store!: () => void;
    upload.mockImplementation((file) => new Promise((resolve) => {
      store = () => resolve({ id: 'f', name: file.name, type: file.type, size: file.size } as unknown as _File);
    }));
    await attach('notes.txt');
    await userEvent.type(box(), 'Hello{Enter}');
    await settled();
    expect(document.activeElement, 'while the upload runs').toBe(box());
    await userEvent.keyboard('more');
    expect(box().value, 'what the box holds while it sends').toBe('Hello');
    store();
    await vi.waitFor(() => { expect(sent).toHaveBeenCalledTimes(1); });
    await settled();
    expect(document.activeElement, 'after the send').toBe(box());
    expect(box().value).toBe('');
  });

  it('stays in the text box while the page writes the post', async () => {
    sent.mockImplementation(() => { busy.value = true; });
    await userEvent.type(box(), 'Hello{Enter}');
    await vi.waitFor(() => { expect(busy.value).toBe(true); });
    await settled();
    expect(document.activeElement, 'while the page is busy').toBe(box());
    busy.value = false;
    await settled();
    await userEvent.keyboard('Again{Enter}');
    expect(sent.mock.calls.map(([{ text }]) => text)).toEqual(['Hello', 'Again']);
  });

  // MUTATION: leave out the `focus()` in `send`, and focus goes with the button as that is disabled.
  it('goes to the text box when the Send button sends', async () => {
    await userEvent.type(box(), 'Hello');
    await userEvent.click(part('send-button')!);
    await vi.waitFor(() => { expect(sent).toHaveBeenCalledTimes(1); });
    await settled();
    expect(document.activeElement).toBe(box());
  });

  // MUTATION: leave focus where the removed button was.
  it('goes to the next file when one is removed, then to the one before, then to the text box', async () => {
    await attach('a.txt', 'b.txt', 'c.txt');
    const removeByKey = async (name: string) => {
      removeButton(name)!.focus();
      await userEvent.keyboard('{Enter}');
      await vi.waitFor(() => { expect(removeButton(name)).toBeNull(); });
      await settled();
      return document.activeElement!.getAttribute('aria-label');
    };
    expect(await removeByKey('b.txt')).toBe('Remove c.txt');
    expect(await removeByKey('c.txt')).toBe('Remove a.txt');
    await removeByKey('a.txt');
    expect(document.activeElement).toBe(box());
  });
});

describe('what a screen reader is told by MessageInput', () => {
  // MUTATION: take the `role="alert"` off, or the file's name out of it.
  it('a file that failed to upload, by name and with the reason', async () => {
    upload.mockRejectedValue(new Error('the network went away'));
    await attach('notes.txt');
    await vi.waitFor(() => { expect(part('attachment-error')?.textContent).toBe('the network went away'); });
    const alerts = [...form.querySelectorAll('[role="alert"]')].map(({ textContent }) => textContent);
    expect(alerts).toEqual(['notes.txt: the network went away']);
  });

  // MUTATION: take the `aria-label` off.
  it('the name of the text box, when the page gives no placeholder', async () => {
    await expect.element(screen.getByRole('textbox', { name: 'Message', exact: true })).toBeInTheDocument();
  });
});
