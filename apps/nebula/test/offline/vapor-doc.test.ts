/**
 * Every section a refusal names is a heading of the `vapor.md` the platform bundle carries to the
 * model. A pure table check, so it needs no running system; in the offline lane because
 * `vapor-check.ts` imports the Vue compiler, which runs in Node.
 */
import { describe, it, expect } from 'vitest';
import { VAPOR_DOC, VAPOR_DOC_SECTIONS } from '../../container/compiler/vapor-check';
import { PLATFORM_FILES } from '../../src/platform-embed';

describe('vapor.md', () => {
  // Mutation: rename a heading in website/docs/nebula/vapor.md and regenerate the embed → its kind reds.
  const page = PLATFORM_FILES[VAPOR_DOC];
  const headings = new Set((page ?? '').split('\n').filter((l) => l.startsWith('## ')).map((l) => l.slice(3).trim()));
  it('is in the platform bundle', () => {
    expect(page).toBeDefined();
  });
  it.each(Object.entries(VAPOR_DOC_SECTIONS))('holds the section the %s refusal names', (_kind, section) => {
    expect(headings.has(section), `vapor.md has no "## ${section}"`).toBe(true);
  });
});
