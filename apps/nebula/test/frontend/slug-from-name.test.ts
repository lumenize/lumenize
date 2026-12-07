/**
 * The address Galaxy create offers for a name (`apps/nebula-studio-ui/src/slug-from-name.ts`). A
 * pure function of a string, so no running system is involved and this is one place `/live` is not
 * the default tier (`live.md`). The scene runs live in `signup-to-first-app`, which types
 * "Inventory Counts" into the form and creates `inventory-counts`.
 */
import { describe, it, expect } from 'vitest';
import { isValidSlug, MAX_SLUG_LENGTH } from '@lumenize/mesh/client';
import { slugFromName } from '../../../nebula-studio-ui/src/slug-from-name';

describe('slugFromName', () => {
  it.each([
    ['Inventory Counts', 'inventory-counts'],
    ['  Field   Notes  ', 'field-notes'],
    ['Q3 / Q4 Plan!', 'q3-q4-plan'],
    // NFKD alone turns a closing accent into a hyphen it then trims; one mid-word needs the strip.
    ['Crème Brûlée', 'creme-brulee'],
    ['already-a-slug', 'already-a-slug'],
    ['--Leading and trailing--', 'leading-and-trailing'],
    ['', ''],
    ['!!!', ''],
  ])('%j offers %j', (name, slug) => {
    expect(slugFromName(name), 'derived slug').toBe(slug);
  });

  it('cuts at the cap, and never leaves a hyphen at the cut', () => {
    const slug = slugFromName('Northwind Traders International Holdings');
    expect(slug.length, 'derived length').toBeLessThanOrEqual(MAX_SLUG_LENGTH);
    expect(slug, 'derived slug').toBe('northwind-traders-internationa');
    // Here the 30th character is the hyphen before `xyz`, which the cut must not keep.
    expect(slugFromName('abcdefghij abcdefghij abcdefg xyz'), 'cut on a hyphen').toBe('abcdefghij-abcdefghij-abcdefg');
  });

  it('offers only what the server takes, for every name above but the empty ones', () => {
    for (const name of ['Inventory Counts', 'Q3 / Q4 Plan!', 'Crème Brûlée', 'Northwind Traders International Holdings']) {
      expect(isValidSlug(slugFromName(name)), `valid slug for ${name}`).toBe(true);
    }
  });
});
