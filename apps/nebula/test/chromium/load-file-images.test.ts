/**
 * `loadFileImages()`: which pictures it loads, when it resolves, and what it rejects with when one
 * does not come. `print.test.ts` prints a page it loaded.
 *
 * In the `chromium` project because a picture shows once a browser has drawn its bytes, and nears
 * the viewport only where there is one. The test answers for the bytes, so one can be late or refused.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLumenizeUi, FileImage, loadFileImages } from '@lumenize/ui';
import { type FactoryResult, type _File } from '@lumenize/resources/frontend';
import { bootstrapFactory } from './factory-harness';
import { mountAsApp, unmountAll } from './mount-as-app';

let page: FactoryResult;
const url = vi.fn<(version: unknown, file: _File) => Promise<string>>();
const failed = vi.fn<(error: Error) => void>();

beforeEach(async () => {
  page = bootstrapFactory();
  await page.ready;
  vi.spyOn(page.client.resources.files, 'url').mockImplementation(url);
  url.mockImplementation(() => drawn());
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  url.mockReset();
  failed.mockReset();
  unmountAll();
  document.querySelectorAll('#lumenize-ui').forEach((el) => el.remove());
  await page.dispose();
});

/** The address of a picture a browser can draw. */
async function drawn(): Promise<string> {
  const canvas = new OffscreenCanvas(8, 8);
  canvas.getContext('2d'); // a canvas with no context makes no picture
  return URL.createObjectURL(await canvas.convertToBlob({ type: 'image/png' }));
}
const refusal = (retryable?: true) => Object.assign(new Error('refused'), retryable && { retryable });

/** A `FileImage` three screens below the viewport, or in something not drawn at all. */
function show(name: string, { undrawn = false } = {}): HTMLImageElement {
  const { host } = mountAsApp(FileImage, {
    plugin: createLumenizeUi({ store: page.store }),
    props: { resource: 'album', validFrom: '2026-12-27T00:00:00.000Z', file: { id: name, name, type: 'image/png', size: 1 }, alt: name, onError: failed },
  });
  host.style.marginTop = '300vh';
  if (undrawn) host.style.display = 'none';
  return host.querySelector('img')!;
}
const shows = (img: HTMLImageElement) => img.complete && img.naturalWidth > 0;
/** What the call rejected with, or `undefined` when it resolved. */
const rejection = (loading: Promise<void>) => loading.then(() => undefined, (error: Error & { missing?: _File[]; retryable?: true }) => error);
const names = (error: { missing?: _File[] } | undefined) => error?.missing?.map(({ name }) => name);

describe('loadFileImages', () => {
  it('resolves on a page with no FileImage', async () => {
    await loadFileImages();
  });

  // MUTATION: load only what the observer has seen, and neither of these comes.
  it('loads a picture far down the page and one not drawn, and resolves once both show', async () => {
    const far = show('far.png');
    const undrawn = show('undrawn.png', { undrawn: true });
    await new Promise((later) => setTimeout(later, 100));
    expect(url, 'before the call').not.toHaveBeenCalled();
    await loadFileImages();
    expect([far, undrawn].map(shows)).toEqual([true, true]);
  });

  // MUTATION: look at the page once, as the call starts.
  it('waits for a picture that is added while it runs', async () => {
    let store!: () => void;
    url.mockImplementation((_version, { name }) => (name === 'first.png' ? new Promise<void>((done) => { store = done; }).then(drawn) : drawn()));
    show('first.png');
    const loading = loadFileImages();
    await vi.waitFor(() => { expect(url).toHaveBeenCalledTimes(1); });
    const added = show('added.png');
    store();
    await loading;
    expect(shows(added)).toBe(true);
  });

  // MUTATIONS: reject at the first failure, before the rest show. Call the failure retryable whatever it says.
  it('rejects once the rest show, naming what is missing', async () => {
    url.mockImplementation((_version, { name }) => {
      if (name === 'gone.png') return Promise.reject(refusal());
      if (name === 'dropped.png') return Promise.reject(refusal(true));
      return new Promise((later) => setTimeout(later, 100)).then(drawn);
    });
    const good = show('good.png');
    show('gone.png');
    show('dropped.png');
    const error = await rejection(loadFileImages());
    expect(error).toMatchObject({ name: 'MissingFileImagesError', message: '2 pictures could not be shown: gone.png, dropped.png', cause: { message: 'refused' } });
    expect(names(error)).toEqual(['gone.png', 'dropped.png']);
    expect('retryable' in error!, 'retryable, with one that a retry cannot bring').toBe(false);
    expect(shows(good)).toBe(true);
  });

  // MUTATION: leave a picture that failed as it is on the next call.
  it('says a retry can help where it can, and the retry asks again', async () => {
    url.mockRejectedValueOnce(refusal(true));
    const img = show('dropped.png');
    expect(await rejection(loadFileImages())).toMatchObject({ name: 'MissingFileImagesError', retryable: true });
    await loadFileImages();
    expect(shows(img)).toBe(true);
  });

  // MUTATIONS: wait for ever. Count the 30 seconds from the start of the call and not from the last picture to show.
  it('gives up on a picture that never comes, 30 seconds after the last one shows', async () => {
    let bring!: () => void;
    url.mockImplementation((_version, { name }) => (name === 'slow.png' ? new Promise<void>((done) => { bring = done; }).then(drawn) : new Promise(() => {})));
    const slow = show('slow.png');
    show('never.png');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    let error: Awaited<ReturnType<typeof rejection>>;
    void rejection(loadFileImages()).then((e) => { error = e; });
    await vi.advanceTimersByTimeAsync(20_000);
    bring();
    const drawnBy = Date.now() + 5_000;
    while (!shows(slow) && Date.now() < drawnBy) await new Promise((frame) => requestAnimationFrame(frame));
    await vi.advanceTimersByTimeAsync(29_000);
    expect(error, '49 seconds in, 29 after the last picture').toBeUndefined();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(names(error)).toEqual(['never.png']);
    expect(error).toMatchObject({ retryable: true });
  });

  // MUTATION: leave out the `@error` on the `<img>`, and the call waits out its 30 seconds.
  it('counts bytes the browser cannot draw as missing, and the FileImage says so', async () => {
    url.mockResolvedValue(URL.createObjectURL(new Blob(['not a picture'], { type: 'image/png' })));
    show('photo.heic');
    const error = await rejection(loadFileImages());
    expect(names(error)).toEqual(['photo.heic']);
    expect('retryable' in error!).toBe(false);
    expect(failed).toHaveBeenCalledTimes(1);
    expect(failed.mock.calls[0]![0]).toMatchObject({ name: 'EncodingError', message: 'This browser cannot show photo.heic' });
  });
});
