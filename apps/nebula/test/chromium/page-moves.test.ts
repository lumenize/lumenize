/**
 * The `chromium` project's setup (`page-moves.ts`) keeps each test's frame: it cancels a move to
 * another document, hands it to the test, and lets a move within the document go through.
 *
 * A component test of the setup itself, since the setup exists only in this project. Each move here
 * names a path no server answers, so one that went through would leave the frame on an error page.
 *
 * A move that went through would not fail these tests by itself: the frame leaves after a test's
 * own assertions run. Measured 2026-12-08 with the setup's cancel removed, vitest reported the file
 * passed, once printing its "iframe … was reloaded during a test" and once printing nothing. So
 * each test also reads `defaultPrevented` from a listener added after the setup's, in the same
 * tick as the move. With the cancel removed, the file then reports no verdict, `Tests (3)` beside
 * vitest's "Cannot connect to the iframe", and the run still exits 0, since the config sets
 * `dangerouslyIgnoreUnhandledErrors`. That count is the sign: no run can fail on a lost frame.
 */
import { describe, expect, it } from 'vitest';
import { takeMoves } from './page-moves';

const navigation = (globalThis as unknown as { navigation: EventTarget }).navigation;

/** Runs `move`, and says whether the `navigate` event it fired had been cancelled by then. */
function cancelled(move: () => void): boolean | undefined {
  let prevented: boolean | undefined;
  const read = (e: Event): void => { prevented = e.defaultPrevented; };
  navigation.addEventListener('navigate', read);
  try { move(); } finally { navigation.removeEventListener('navigate', read); }
  return prevented;
}

describe('the chromium setup keeps the frame', () => {
  it('cancels a move to another document and hands it to the test', () => {
    const before = location.href;
    expect(cancelled(() => location.assign('/page-moves-elsewhere')), 'the setup cancels the move').toBe(true);
    expect(takeMoves(), 'the move is recorded').toEqual([new URL('/page-moves-elsewhere', before).href]);
    expect(location.href, 'the frame stays where it was').toBe(before);
  });

  it('cancels a reload', () => {
    const before = location.href;
    expect(cancelled(() => location.reload()), 'the setup cancels the reload').toBe(true);
    expect(takeMoves(), 'the reload is recorded').toEqual([before]);
  });

  it('lets a move within the document go through', () => {
    expect(cancelled(() => { location.hash = '#page-moves'; }), 'the setup lets the hash change go').toBe(false);
    expect(takeMoves(), 'a hash change is not a move to another document').toEqual([]);
    expect(location.hash).toBe('#page-moves');
    history.replaceState(null, '', location.pathname + location.search);
  });
});
