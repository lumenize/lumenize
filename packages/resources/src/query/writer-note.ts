/**
 * What a filter is told when it names who wrote a resource's current snapshot. Shared by the
 * host's refusal and the client's console warning, and free of imports so both graphs take it.
 */

/** The `meta.` paths that name the writer of the current snapshot. */
const WRITER_PATHS = new Set(['meta.recordedClaims.sub', 'meta.recordedClaims.profileId']);

/**
 * The note, naming the path the filter used: such a filter answers who LAST CHANGED a resource,
 * so a colleague's edit takes a resource out of "mine".
 */
export function writerNote(path: string): string {
  return `"${path}" answers who last changed a resource, never whose it is: an edit by someone else takes the ` +
    'resource out of the result. To list what is someone\'s, give each person a node of their own and query at it';
}

/** The first writer path `filter` names, at any depth, or `undefined`. */
export function writerPathIn(filter: unknown): string | undefined {
  if (Array.isArray(filter)) {
    for (const each of filter) {
      const found = writerPathIn(each);
      if (found) return found;
    }
    return undefined;
  }
  if (typeof filter !== 'object' || filter === null) return undefined;
  for (const [key, value] of Object.entries(filter)) {
    if (WRITER_PATHS.has(key)) return key;
    if (key === '$and' || key === '$or' || key === '$nor' || key === '$not') {
      const found = writerPathIn(value);
      if (found) return found;
    }
  }
  return undefined;
}
