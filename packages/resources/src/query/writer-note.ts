/**
 * What a filter is told when it names who wrote a resource's current snapshot, and the walk that
 * finds the paths a filter names. Shared by the host and the client, and free of imports so both
 * graphs take it.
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

/**
 * Every path `filter` names, at any depth of `$and`, `$or`, `$nor` and `$not`, in the order it
 * names them: `{ $or: [{ 'value.stage': 'won' }, { 'meta.deleted': true }] }` names
 * `value.stage`, then `meta.deleted`.
 */
export function pathsIn(filter: unknown, into: Set<string> = new Set()): Set<string> {
  if (Array.isArray(filter)) {
    for (const each of filter) pathsIn(each, into);
  } else if (typeof filter === 'object' && filter !== null) {
    for (const [key, value] of Object.entries(filter)) {
      if (key === '$and' || key === '$or' || key === '$nor' || key === '$not') pathsIn(value, into);
      else into.add(key);
    }
  }
  return into;
}

/** The first writer path `filter` names, at any depth, or `undefined`. */
export function writerPathIn(filter: unknown): string | undefined {
  for (const path of pathsIn(filter)) if (WRITER_PATHS.has(path)) return path;
  return undefined;
}
