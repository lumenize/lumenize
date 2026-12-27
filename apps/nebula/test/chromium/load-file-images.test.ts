/**
 * `loadFileImages()`: which pictures it loads, when it resolves, and what it rejects with when one
 * does not come. `print.test.ts` prints a page it loaded.
 *
 * In the `chromium` project because a picture shows once a browser has drawn its bytes, and nears
 * the viewport only where there is one. The test answers for the bytes, so one can be late or refused.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shallowReactive } from 'vue';
import { createLumenizeUi, FileImage, loadFileImages } from '@lumenize/ui';
import { type FactoryResult, type _File } from '@lumenize/resources/frontend';
import { bootstrapFactory } from './factory-harness';
import { mountAsApp, unmountAll, type MountedApp } from './mount-as-app';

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

const fileNamed = (name: string) => ({ id: name, name, type: 'image/png', size: 1 }) as unknown as _File;

/** A `FileImage` three screens below the viewport, or in something not drawn at all, and what holds it. */
function mount(name: string, { undrawn = false } = {}): MountedApp & { props: { file: _File } } {
  const props = shallowReactive({
    resource: 'album', validFrom: '2026-12-27T00:00:00.000Z', file: fileNamed(name), alt: name, loading: 'lazy', onError: failed,
  });
  const mounted = mountAsApp(FileImage, { plugin: createLumenizeUi({ store: page.store }), props: { $: [() => props] } }); // `$` keeps them live
  mounted.host.style.marginTop = '300vh';
  if (undrawn) mounted.host.style.display = 'none';
  return Object.assign(mounted, { props });
}
const show = (name: string, options?: { undrawn: boolean }) => mount(name, options).host.querySelector('img')!;
/** Leave the file of this name to come when the test says so, and bring every other at once. */
function hold(...held: string[]): Record<string, () => void> {
  const bring: Record<string, () => void> = {};
  url.mockImplementation((_version, { name }) => (held.includes(name) ? new Promise<void>((done) => { bring[name] = done; }).then(drawn) : drawn()));
  return bring;
}
const shows = (img: HTMLImageElement) => img.complete && img.naturalWidth > 0;
/** What the call rejected with, or `undefined` when it resolved. */
const rejection = (loading: Promise<void>) => loading.then(() => undefined, (error: Error & { missing?: _File[]; retryable?: true }) => error);
const names = (error: { missing?: _File[] } | undefined) => error?.missing?.map(({ name }) => name);

describe('loadFileImages', () => {
  // MUTATION: return only once some picture shows, and it rejects with nothing missing.
  it('resolves on a page with no FileImage', async () => {
    await expect(loadFileImages()).resolves.toBeUndefined();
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
    const bring = hold('first.png');
    show('first.png');
    const loading = loadFileImages();
    await vi.waitFor(() => { expect(url).toHaveBeenCalledTimes(1); });
    const added = show('added.png');
    bring['first.png']!();
    await loading;
    expect(shows(added)).toBe(true);
  });

  // MUTATIONS: keep a picture on the list once it leaves the page, or tell no running call that one left.
  it('stops waiting for a picture that leaves the page while it runs', async () => {
    hold('leaves.png');
    const leaves = mount('leaves.png');
    const stays = show('stays.png');
    const loading = loadFileImages();
    await vi.waitFor(() => { expect(shows(stays)).toBe(true); });
    leaves.unmount();
    await loading;
  });

  // MUTATION: ask for the new file only near the viewport, and it never comes.
  it('waits for the new file of a picture that changes while it runs', async () => {
    const bring = hold('old.png', 'new.png');
    const { host, props } = mount('old.png');
    let settled = false;
    const loading = loadFileImages().then(() => { settled = true; });
    await vi.waitFor(() => { expect(bring['old.png']).toBeDefined(); });
    props.file = fileNamed('new.png');
    await vi.waitFor(() => { expect(bring['new.png']).toBeDefined(); });
    bring['old.png']!();
    await new Promise((later) => setTimeout(later, 100));
    expect(settled, 'with only the old file here').toBe(false);
    bring['new.png']!();
    await loading;
    expect(shows(host.querySelector('img')!)).toBe(true);
  });

  // MUTATION: start again a picture that is loading, and the first call's own request is dropped.
  it('asks for each picture once when it is called twice at once', async () => {
    const imgs = [show('one.png'), show('two.png')];
    await Promise.all([loadFileImages(), loadFileImages()]);
    expect(imgs.map(shows)).toEqual([true, true]);
    expect(url).toHaveBeenCalledTimes(2);
  });

  // MUTATION: make only a picture the call itself starts `eager`, and the browser holds this one's bytes back.
  it('shows a picture the person scrolled past before it came', async () => {
    const bring = hold('passed.png');
    const { host } = mount('passed.png');
    const img = host.querySelector('img')!;
    img.scrollIntoView();
    await vi.waitFor(() => { expect(bring['passed.png']).toBeDefined(); });
    host.style.marginTop = '2000vh'; // far past where a browser loads a lazy picture ahead of need
    scrollTo(0, 0);
    bring['passed.png']!();
    await loadFileImages();
    expect(shows(img)).toBe(true);
    expect(url).toHaveBeenCalledTimes(1);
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

  // MUTATIONS: wait for ever. Count the 30 seconds from the start of the call. Extend them only when
  // more pictures show than ever did, and the swapped one adds nothing.
  it('gives up 30 seconds after the last picture shows', async () => {
    const bring = hold('slow.png', 'swapped.png', 'never.png');
    const { host, props } = mount('slow.png');
    show('never.png');
    const img = host.querySelector('img')!;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    /** Bring a file, and wait on the browser's own clock until it is drawn. */
    const arrives = async (name: string) => {
      bring[name]!();
      const drawnBy = Date.now() + 5_000;
      while (!shows(img) && Date.now() < drawnBy) await new Promise((frame) => requestAnimationFrame(frame));
    };
    let error: Awaited<ReturnType<typeof rejection>>;
    void rejection(loadFileImages()).then((e) => { error = e; });
    await vi.advanceTimersByTimeAsync(20_000);
    await arrives('slow.png');
    await vi.advanceTimersByTimeAsync(20_000);
    props.file = fileNamed('swapped.png');
    await vi.advanceTimersByTimeAsync(0);
    await arrives('swapped.png');
    await vi.advanceTimersByTimeAsync(29_000);
    expect(error, '29 seconds after the last picture').toBeUndefined();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(names(error)).toEqual(['never.png']);
    expect(error).toMatchObject({ retryable: true, cause: { message: 'never.png did not come within 30 seconds' } });
  });

  describe('on a retry after it gave up', () => {
    /** A picture whose first request has not answered, and a call that has given up on it. */
    async function gaveUp() {
      const bring = hold('late.png');
      const img = show('late.png');
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
      const first = rejection(loadFileImages());
      await vi.advanceTimersByTimeAsync(31_000);
      expect(names(await first)).toEqual(['late.png']);
      return { bring, img };
    }

    // MUTATION: ask again at once, and a download longer than 30 seconds never ends.
    it('waits for a slow picture that is still on its way', async () => {
      const { bring, img } = await gaveUp();
      const retry = loadFileImages();
      await vi.advanceTimersByTimeAsync(20_000);
      bring['late.png']!();
      await retry;
      expect(shows(img)).toBe(true);
      expect(url).toHaveBeenCalledTimes(1);
    });

    // MUTATIONS: never ask again, and the retry gives up as the first call did. Ask again without end.
    it('asks again for one whose request never answers', async () => {
      const { img } = await gaveUp();
      const retry = rejection(loadFileImages());
      await vi.advanceTimersByTimeAsync(31_000);
      expect(url).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(31_000);
      expect(names(await retry)).toEqual(['late.png']);
      hold();
      const last = loadFileImages();
      await vi.advanceTimersByTimeAsync(31_000);
      await last;
      expect(shows(img)).toBe(true);
    });

    // MUTATION: look for what another call gave up on as this one's time runs out.
    it('leaves a call already running its own 30 seconds', async () => {
      hold('late.png');
      show('late.png');
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
      const first = rejection(loadFileImages());
      await vi.advanceTimersByTimeAsync(10_000);
      let second: Awaited<ReturnType<typeof rejection>>;
      void rejection(loadFileImages()).then((e) => { second = e; });
      await vi.advanceTimersByTimeAsync(21_000);
      expect(names(await first)).toEqual(['late.png']);
      expect(second, '21 seconds into the second call').toBeUndefined();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(names(second)).toEqual(['late.png']);
      expect(url).toHaveBeenCalledTimes(1);
    });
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
