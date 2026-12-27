/**
 * Every `FileImage` on the page, and {@link loadFileImages}, which loads them all for a page about to
 * print. Each `FileImage` joins this list when it is mounted and leaves it when it goes, whichever
 * app or overlay it sits in.
 */
import { nextTick } from 'vue';
import type { _File } from '@lumenize/resources/frontend';

/** One `FileImage`, as {@link loadFileImages} sees it. */
export interface PagePicture {
  readonly file: _File;
  /** `waiting` until it comes near the viewport, or the Error that kept its last load from showing. */
  readonly state: 'waiting' | 'loading' | 'shown' | Error;
  /** Start a load at once, wherever it sits on the page. */
  loadNow(): void;
}

/** How long {@link loadFileImages} waits with no further picture showing before it gives up. */
const QUIET_MS = 30_000;

const pictures = new Set<PagePicture>();
const watchers = new Set<() => void>();

/** Put a picture on the page's list. Its first `state` is told of by {@link pictureChanged}. */
export function addPicture(picture: PagePicture): void {
  pictures.add(picture);
}

export function removePicture(picture: PagePicture): void {
  pictures.delete(picture);
  pictureChanged();
}

/** Tell a running {@link loadFileImages} that a picture's `state` changed. */
export function pictureChanged(): void {
  for (const wake of watchers) wake();
}

/** Settles at the next {@link pictureChanged}, or after `ms`. */
function nextChange(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const wake = () => { watchers.delete(wake); clearTimeout(timer); resolve(); };
    const timer = setTimeout(wake, ms);
    watchers.add(wake);
  });
}

/**
 * What {@link loadFileImages} rejects with when some picture on the page does not show. `missing`
 * holds the `_File` of each, so the page can say which by its `name`, and `cause` is the first
 * one's own Error. It carries `retryable: true` only when a retry could bring every one of them.
 */
export class MissingFileImagesError extends Error {
  override name = 'MissingFileImagesError';
  // `declare`, so an Error a retry cannot help carries no `retryable` key at all (ADR-026).
  declare readonly retryable?: true;

  constructor(public readonly missing: _File[], options: { retryable: boolean; cause?: unknown }) {
    super(
      `${missing.length} picture${missing.length === 1 ? '' : 's'} could not be shown: ${missing.map(({ name }) => name || 'an unnamed picture').join(', ')}`,
      options.cause === undefined ? undefined : { cause: options.cause },
    );
    if (options.retryable) (this as { retryable?: true }).retryable = true;
  }
}

/**
 * Load every `FileImage` on the page now, wherever it sits, and resolve once all of them show:
 * `await loadFileImages(); window.print();`. A `FileImage` otherwise fetches its picture only near the
 * viewport, so a long page prints without most of its pictures.
 *
 * It takes in what the page renders in the current task, so it may be called right after a change to
 * what is shown, and it also waits for a picture added while it runs. A picture that failed before is
 * asked for again. When one cannot be shown, it rejects with {@link MissingFileImagesError} once no
 * other is still loading, or once 30 seconds pass with no further picture showing.
 */
export async function loadFileImages(): Promise<void> {
  await nextTick();
  for (const picture of pictures) if (picture.state instanceof Error) picture.loadNow();
  let most = -1;
  let deadline = 0;
  for (;;) {
    for (const picture of pictures) if (picture.state === 'waiting') picture.loadNow();
    const missing = [...pictures].filter(({ state }) => state !== 'shown');
    if (missing.length === 0) return;
    // Only a new high counts, so a picture that keeps starting over cannot hold this open for ever.
    const shown = pictures.size - missing.length;
    if (shown > most) {
      most = shown;
      deadline = performance.now() + QUIET_MS;
    }
    const left = deadline - performance.now();
    if (left <= 0 || missing.every(({ state }) => state instanceof Error)) {
      const errors = missing.map(({ state }) => state).filter((state) => state instanceof Error);
      throw new MissingFileImagesError(missing.map(({ file }) => file), {
        // One still loading may yet arrive, and one that failed says itself whether a retry can help.
        retryable: errors.every((error) => (error as { retryable?: unknown }).retryable === true),
        cause: errors[0],
      });
    }
    await nextChange(left);
  }
}
