/**
 * How the chat history renders a turn's last build from its stored record, as a table.
 *
 * In the vitest-plugin lane rather than `/live`: `renderHistoryBundle` is a pure function of the
 * entries, and a record stored before the source check existed, with no `refusals`, is a shape no
 * running system writes any more, so only a table can hand it over.
 */
import { describe, it, expect } from 'vitest';
import { renderHistoryBundle } from '../src/codegen-loop';
import type { HistoryEntry } from '../src/codegen-loop';

const agent = (manifest: Partial<NonNullable<HistoryEntry['manifest']>>): HistoryEntry => ({
  speaker: 'agent', content: 'Done.', answers: ['p1'],
  manifest: { stop: 'complete', rounds: 2, appliedPaths: [], ...manifest },
});

describe('renderHistoryBundle', () => {
  // Mutation: `problemsOfRecord` without its `?? []` for refusals → the old record throws.
  it.each([
    { name: 'a record stored before the source check, with findings and no refusals',
      e: agent({ findings: ['src/App.vue(1,1): error TS2322: x'] }),
      line: '- agent (answers p1): Done. [stop=complete rounds=2 findings=src/App.vue(1,1): error TS2322: x]' },
    { name: 'a record with neither', e: agent({}), line: '- agent (answers p1): Done. [stop=complete rounds=2]' },
    { name: 'a record with an empty refusals list', e: agent({ findings: [], refusals: [] }),
      line: '- agent (answers p1): Done. [stop=complete rounds=2]' },
    { name: 'a record with a refusal, which gives its first line alone',
      e: agent({ refusals: ['[v-memo] src/App.vue:2  v-memo="[a]"\n  Write instead:  x\n  Why: y'] }),
      line: '- agent (answers p1): Done. [stop=complete rounds=2 refusals=[v-memo] src/App.vue:2  v-memo="[a]"]' },
  ])('$name', ({ e, line }) => {
    expect(renderHistoryBundle([e]).split('\n').at(-1)).toBe(line);
  });
});
