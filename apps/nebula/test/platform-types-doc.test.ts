/**
 * The API reference's table of the platform's types names every one of them, with the ops a page's
 * `transaction` may send for it (`packages/resources/src/platform-types.ts`). A page's author and
 * Studio's model read the table, and the client door and the store read the list.
 *
 * In-lane: it compares two texts, and the bundle carries the page.
 */
import { describe, it, expect } from 'vitest';
import { PLATFORM_RESOURCE_TYPES } from '@lumenize/resources/platform-types';
import { PLATFORM_FILES } from '../src/platform-embed';

/** Declared for a field or for meta, so no resource has the type and the table leaves it out. */
const NO_RESOURCE_HAS = ['_File', '_SnapshotMeta'];

describe('the API reference\'s table of the platform\'s types', () => {
  // Mutations: add an op to one type's list, and its row reds. Add a type, and the names do.
  it('names each type a resource may have, with the ops its entry lists', () => {
    const page = Object.entries(PLATFORM_FILES).find(([path]) => path.endsWith('/api-reference.md'))![1];
    const section = page.split('\n## ').find((text) => text.startsWith('The platform\'s types'))!;
    const rows = section.split('\n').filter((line) => line.startsWith('| `_')).map((line) => {
      const [type, , sends] = line.slice(1, -1).split('|').map((cell) => cell.trim());
      return [type!.replaceAll('`', ''), sends!.startsWith('Nothing.') ? [] : [...sends!.matchAll(/`(\w+)`/g)].map((m) => m[1])];
    });
    const listed = PLATFORM_RESOURCE_TYPES.filter(({ name }) => !NO_RESOURCE_HAS.includes(name)).map(({ name, clientTransaction }) => [name, [...clientTransaction]]);
    expect(Object.fromEntries(rows)).toEqual(Object.fromEntries(listed));
    expect(rows).toHaveLength(listed.length);
  });
});
