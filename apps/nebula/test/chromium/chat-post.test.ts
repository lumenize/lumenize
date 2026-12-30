/**
 * `ChatPost` and `TurnLine`, the parts a chat of ours is drawn with, on their own.
 *
 * Each is drawn from its props alone, so no running system is needed to hold every case. The page these
 * tests run on has no stylesheet, so they read the classes and not the layout. `/live`'s
 * `studio-chat-reload` sees both drawn on Studio's page, and what a pointer is over there.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatPost, createLumenizeUi, TurnLine, type Shown } from '@lumenize/ui';
import type { _File } from '@lumenize/resources/frontend';
import { bootstrapFactory } from './factory-harness';
import { mountAsApp, unmountAll } from './mount-as-app';

afterEach(() => {
  vi.restoreAllMocks();
  unmountAll();
  document.getElementById('lumenize-ui')?.remove();
});

const agent: Shown = { name: 'Lumenize', agent: true };
const coach: Shown = { name: 'Coach', agent: false };
const jennifer: Shown = { name: 'Jennifer', fullName: 'Jennifer Baker', agent: false };
const reply = { face: agent, byline: 'Lumenize', bylineTitle: 'Answers Jennifer', content: 'Done: the title is **bold**.' };

const part = (host: HTMLElement, testId: string): HTMLElement | null => host.querySelector(`[data-testid="${testId}"]`);
const pictures = (host: HTMLElement): Array<string | null> => [...part(host, 'chat-pictures')!.querySelectorAll('[title]')].map((one) => one.getAttribute('title'));

describe('a post of a chat', () => {
  // MUTATIONS: draw `behind` whether the page hands one or not. Show `name` on hover, never `fullName`.
  it('shows the one picture it is given, with a full name on hover', () => {
    const { host } = mountAsApp(ChatPost, { props: { face: jennifer, byline: 'Jennifer', bylineTitle: 'Jennifer Baker', content: 'Make the title **bold**' } });
    expect(pictures(host)).toEqual(['Jennifer Baker']);
    expect(part(host, 'chat-byline')!.title).toBe('Jennifer Baker');
    expect(host.querySelector('strong')?.textContent).toBe('bold');
  });

  // MUTATION: give the second picture the first one's place, and it is nowhere to be pointed at.
  it('shows a second picture behind the first, where a pointer can find each', () => {
    const { host } = mountAsApp(ChatPost, { props: { face: coach, behind: jennifer, byline: 'Coach for Jennifer', content: 'Hello' } });
    expect(pictures(host)).toEqual(['Coach', 'Jennifer Baker']);
    const [front, behind] = [...part(host, 'chat-pictures')!.querySelectorAll('[title]')] as HTMLElement[];
    // The page these tests run on has no stylesheet, so what the classes ask for is what is checked.
    expect(front!.className).toContain('z-10');
    expect(front!.className).toContain('left-0');
    expect(behind!.className).toContain('left-3');
    expect(behind!.className).not.toContain('z-10');
  });

  // MUTATION: show the line whether the page names a reader or not.
  it('says who has read it, once the page names them', () => {
    const drawn = (readBy?: string) => part(mountAsApp(ChatPost, { props: { face: jennifer, byline: 'Jennifer', content: 'Hello', readBy } }).host, 'chat-read')?.textContent;
    expect([drawn(), drawn('Lumenize')]).toEqual([undefined, 'Read by Lumenize']);
  });

  // MUTATION: leave out the `@error` on `FileLink`, and the page is never told.
  it('tells the page of a file that could not be saved', async () => {
    const page = bootstrapFactory();
    await page.ready;
    const real = page.client.resources;
    const url = vi.fn().mockRejectedValue(new Error('no such file'));
    vi.spyOn(page.client, 'resources', 'get').mockReturnValue({ ...real, files: { ...real.files, url } } as unknown as typeof real);
    const failed = vi.fn();
    const notes = { id: crypto.randomUUID(), name: 'notes.md', type: 'text/markdown', size: 5 } as unknown as _File;
    const { host } = mountAsApp(ChatPost, {
      plugin: createLumenizeUi({ store: page.store }),
      props: { ...reply, version: { id: 'post-1', validFrom: '2026-12-26T00:00:00.000Z' }, attachments: [notes], onFileError: failed },
    });
    part(host, 'chat-attachments')!.querySelector('a')!.click();
    await vi.waitFor(() => { expect(failed).toHaveBeenCalledTimes(1); });
    expect((failed.mock.calls[0]![0] as Error).message).toBe('no such file');
    await page.dispose();
  });
});

describe('the line for a turn at work', () => {
  // MUTATIONS: show the badge at 0 steps. Say "steps" of one.
  it('shows the clock, the steps and the last words that it is given, and none that it is not', () => {
    const { host } = mountAsApp(TurnLine, { props: { says: 'Lumenize is working', pulsing: true, clock: '0:12', steps: 1, latest: 'wrote src/App.vue' } });
    expect(['turn-line', 'turn-clock', 'turn-steps', 'turn-latest'].map((id) => part(host, id)?.textContent)).toEqual(['Lumenize is working', '0:12', '1 step', 'wrote src/App.vue']);
    const bare = mountAsApp(TurnLine, { props: { says: 'Lumenize is thinking…', pulsing: true, clock: '0:01', steps: 0 } });
    expect(part(bare.host, 'turn-steps')).toBeNull();
    expect(part(bare.host, 'turn-latest')).toBeNull();
  });

  // MUTATIONS: emit `open` whether `opens` is given or not. Draw a `div` in both cases.
  it('is a button that says it was clicked only where the page says what a click opens', () => {
    const open = vi.fn();
    const plain = mountAsApp(TurnLine, { props: { says: 'Sam is thinking…', pulsing: true, clock: '0:01', onOpen: open } });
    part(plain.host, 'turn-line')!.click();
    expect(open).not.toHaveBeenCalled();
    expect(plain.host.querySelector('button')).toBeNull();

    const clickable = mountAsApp(TurnLine, { props: { says: 'Lumenize is working', pulsing: true, clock: '0:01', opens: 'Click to read the full transcript', onOpen: open } });
    part(clickable.host, 'turn-line')!.click();
    expect(open).toHaveBeenCalledTimes(1);
    expect(clickable.host.querySelector('button')!.title).toBe('Click to read the full transcript');
  });
});
