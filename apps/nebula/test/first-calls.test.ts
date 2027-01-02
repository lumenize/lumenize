/**
 * The calls to other mesh nodes that a turn makes before it asks its model (`src/first-calls.ts`).
 *
 * In-lane on purpose (`live.md` § *`/live` is the DEFAULT tier*): what it decides is which of two
 * answers to keep, and no running system can be made to answer the earlier of two calls last.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FirstCalls } from '../src/first-calls';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** Make one call for the settings, and answer the id of its wait and what the wait brings. */
function ask(calls: FirstCalls): { id: string; done: Promise<Map<string, unknown>> } {
  let id = '';
  const done = calls.make(new Map([['settings', (wait: string) => { id = wait; }]]));
  return { id, done };
}

describe('an answer that comes late', () => {
  // MUTATIONS: keep whatever comes. Keep none once its wait is over. Keep one of a wait that this
  // object never made over one of its own.
  it('is kept, unless a later call\'s answer is kept already', async () => {
    const calls = new FirstCalls('nebula.test.firstCalls', 1_000);
    const kept: string[] = [];
    const keep = (answer: string): void => { kept.push(answer); };

    const first = ask(calls);
    await vi.advanceTimersByTimeAsync(1_000);
    await first.done;
    const second = ask(calls);
    const third = ask(calls);
    calls.answered(third.id, 'settings', 'the third\'s', keep);
    calls.answered(first.id, 'settings', 'the first\'s', keep);
    calls.answered(second.id, 'settings', 'the second\'s', keep);
    calls.answered(`9.${crypto.randomUUID()}`, 'settings', 'from before a restart', keep);
    expect(kept).toEqual(['the third\'s']);
    // One that is not kept still ends its own wait.
    await expect(Promise.all([second.done, third.done])).resolves.toHaveLength(2);

    const fourth = ask(calls);
    await vi.advanceTimersByTimeAsync(1_000);
    calls.answered(fourth.id, 'settings', 'the fourth\'s', keep);
    expect(kept).toEqual(['the third\'s', 'the fourth\'s']);
  });

  it('is kept from before a restart, where nothing else is', () => {
    const kept: string[] = [];
    new FirstCalls('nebula.test.firstCalls', 1_000).answered(`9.${crypto.randomUUID()}`, 'settings', 'early', (answer: string) => { kept.push(answer); });
    expect(kept).toEqual(['early']);
  });

  // MUTATION: take the answer as kept before it is, and one that can't be stored stops an earlier one.
  it('leaves an earlier one to be kept where it could not be', () => {
    const calls = new FirstCalls('nebula.test.firstCalls', 1_000);
    const [first, second] = [ask(calls), ask(calls)];
    const kept: string[] = [];
    calls.answered(second.id, 'settings', 'bad', () => { throw new Error('not stored'); });
    calls.answered(first.id, 'settings', 'good', (answer: string) => { kept.push(answer); });
    expect(kept).toEqual(['good']);
  });
});
