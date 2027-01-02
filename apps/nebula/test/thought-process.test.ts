/**
 * A turn told in one piece of text, for the page's thought process (`src/thought-process.ts`).
 *
 * No running system: it is a function of the rounds and the summary it is handed. A real turn's
 * thought process is read in `studio-chat-reload`.
 */
import { describe, it, expect } from 'vitest';
import type { TurnSummary } from '../src/chat-constants';
import { thoughtProcess } from '../src/thought-process';

const summary = (over: Partial<TurnSummary> = {}): TurnSummary =>
  ({ message: 'reply', model: 'm', rounds: 1, stop: 'complete', appliedPaths: [], ...over });
const call = (name: string, args: unknown, outcome: { result?: unknown; error?: string } = { result: { ok: true } }) =>
  ({ raw: { id: crypto.randomUUID(), type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } }, ...outcome });
const round = (index: number, calls: unknown[] = [], reasoning?: string) =>
  ({ value: { message: 'reply', index, text: '', calls, ...(reasoning !== undefined ? { reasoning } : {}) } });

describe('thoughtProcess', () => {
  // Mutation: take the rounds as the query hands them → "second" comes first.
  it('tells the reasoning of every round in the order the rounds ran', () => {
    expect(thoughtProcess([round(2, [], 'second'), round(1, [], 'first')], summary()))
      .toMatch(/^🧠 Reasoning\n\nfirst[^]*second/);
  });

  it('has no reasoning part for a turn whose rounds stored none', () => {
    expect(thoughtProcess([round(1)], summary())).not.toContain('🧠');
  });

  // Mutations: show the first content written to a path → "old" is shown; count a call with no
  // result → the refused write is shown as written.
  it('shows each file as the turn left it, and none that was not written', () => {
    const told = thoughtProcess([
      round(1, [call('write_file', { path: 'src/App.vue', content: 'old' })]),
      round(2, [
        call('write_file', { path: 'src/App.vue', content: 'new' }),
        call('edit_file', { path: 'src/ontology.d.ts', anchor: 'a', replacement: 'b, now' }),
        call('write_file', { path: 'src/refused.vue', content: 'nope' }, { error: 'refused' }),
      ]),
    ], summary({ appliedPaths: ['src/App.vue', 'src/ontology.d.ts'] }));
    expect(told).toContain('📝 src/App.vue\n```\nnew\n```');
    expect(told).not.toContain('old');
    expect(told).toContain('src/ontology.d.ts (edit)');
    expect(told).toContain('b, now');
    expect(told).not.toContain('refused.vue');
  });

  // A model can send arguments that are not JSON, and the round keeps them as they came.
  it('passes over a call whose arguments are not JSON', () => {
    expect(thoughtProcess([round(1, [call('write_file', '{ not json')], 'hm')], summary())).toContain('hm');
  });

  // Mutation: prefer `stop` to `detail` → the first reads only `loop-detected`.
  it('ends with why the turn stopped, the files, and what its build check said', () => {
    expect(thoughtProcess([], summary({ stop: 'loop-detected', detail: 'repeated tool call edit_file' })))
      .toBe('🔧 repeated tool call edit_file\nFiles: (none) — no build this turn');
    const checked = { checked: ['src/App.vue'], findings: [], refusals: [] };
    expect(thoughtProcess([], summary({ appliedPaths: ['src/App.vue'], build: checked })))
      .toMatch(/^🔧 complete\nFiles: src\/App\.vue — checked clean/);
    expect(thoughtProcess([], summary({ build: { ...checked, findings: ['src/App.vue(1,1): error TS2339'] } })))
      .toContain('error TS2339');
  });
});
