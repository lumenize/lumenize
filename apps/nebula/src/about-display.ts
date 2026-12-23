/**
 * What a page shows for an account or an app: the name, picture and description its `_About`
 * holds, or its slug. Every page that shows a scope reads it through {@link aboutDisplay}, so the
 * rule for a scope with no name sits in one place a test can reach, not in a template.
 */
import { picturePath } from '@lumenize/resources/client';

/** What a page renders for one scope. `named` is false while it shows the slug. */
export interface AboutDisplay {
  name: string;
  named: boolean;
  /** A path the picture route returned, or absent: see `picturePath`. */
  picture?: string;
  description?: string;
}

/**
 * The display for a scope whose slug is `slug` (`crm` for the app `acme.crm`), from its `_About` as
 * the store holds it: `undefined` until the mesh node answers, `null` when nothing holds the id, an
 * entry carrying `readError` when the viewer cannot read it, or the Resource. Each of the first three,
 * and a name that is missing or blank, shows the slug. A picture shows only when it is a path the
 * picture route returned.
 */
export function aboutDisplay(entry: unknown, slug: string): AboutDisplay {
  const value = (entry as { value?: unknown; readError?: unknown } | null | undefined)?.readError === undefined
    ? (entry as { value?: unknown } | null | undefined)?.value
    : undefined;
  const about = typeof value === 'object' && value !== null ? value as { name?: unknown; picture?: unknown; description?: unknown } : {};
  const name = typeof about.name === 'string' ? about.name.trim() : '';
  const picture = picturePath(about.picture);
  const description = typeof about.description === 'string' && about.description.trim() !== '' ? about.description : undefined;
  return {
    name: name || slug,
    named: name !== '',
    ...(picture ? { picture } : {}),
    ...(description ? { description } : {}),
  };
}
