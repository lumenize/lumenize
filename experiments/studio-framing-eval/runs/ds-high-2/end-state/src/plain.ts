/**
 * A plain copy of a value read from the store.
 *
 * What `store.resources.<type>[id].value` hands back is a Vue reactive proxy. A write
 * that carries a proxy into `client.resources.transaction` fails to clone, so anything
 * read out of the store and written back — a trail, a list, a diary of notes — is
 * copied through here first. `Date`s stay `Date`s, so a stored day round-trips.
 */
export function plain<T>(value: T): T {
  if (value instanceof Date) return new Date(value.getTime()) as unknown as T;
  if (Array.isArray(value)) return value.map((item) => plain(item)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = plain(item);
    }
    return out as T;
  }
  return value;
}
