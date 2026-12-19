/**
 * The shape of a picture the platform serves, `/pictures/{uuid}.{ext}`, which both the route and
 * every page that renders a picture read. It names no host, so each `<img>` resolves it against the
 * host that served its page, every one of which answers `/pictures` (`profile-pictures.ts`).
 *
 * A stored `picture` is written by whoever may write its Resource, and a `transaction` can store any
 * string there. A page that bound the value straight to an `<img>` would have every viewer's browser
 * fetch whatever URL was stored, from a host we do not run. So a page renders a picture only through
 * {@link picturePath}, which answers only for a path the route itself returned.
 */

export const PICTURES_PREFIX = '/pictures';

/** `{uuid}.{ext}` and nothing else — no `/`, no `..`, no query. */
const KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|gif|webp)$/;

/** The public URL segment (`{uuid}.{ext}`) is exactly what may follow `/pictures/`. */
export function isPictureKey(segment: string): boolean {
  return KEY_RE.test(segment);
}

/**
 * The value to bind to an `<img>`'s `src`, or `undefined` when there is nothing to render: the
 * stored value is a path the picture route returned, `/pictures/b1c4…e2.png`, or it is not shown.
 * An off-site URL, a `data:` URL and a path elsewhere on the host all read as no picture.
 */
export function picturePath(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.startsWith(`${PICTURES_PREFIX}/`)) return undefined;
  return isPictureKey(value.slice(PICTURES_PREFIX.length + 1)) ? value : undefined;
}
