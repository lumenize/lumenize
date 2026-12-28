/**
 * The rule every wait for a new app's host follows (`apps/nebula-studio-ui/src/host-wait.ts`): when
 * the host is ready, when the wait has gone wrong, and what each says.
 *
 * In-lane with the clock moved, because the wait goes wrong only after ten minutes. `waiting-page`
 * drives the rule's other half in a browser. Whether a real `no-cors` probe rejects through a failing
 * TLS handshake is the deployed pass's to show, with a real certificate.
 */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import {
  ANSWER_GAP_MS, ANSWERS_IN_A_ROW, OVERDUE_MS, PROBE_INTERVAL_MS, waitUntilHostAnswers,
} from '../../../nebula-studio-ui/src/host-wait';

const APP = 'https://crm.acme.lumenize.dev/';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** A host answering each probe as `script` says, `+` an answer and `-` a miss, its last one for good. */
function scripted(script: string) {
  const asked: { origin: string; at: number }[] = [];
  const began = Date.now();
  return {
    asked,
    probe: async (origin: string) => {
      const answer = script[Math.min(asked.length, script.length - 1)];
      asked.push({ origin, at: Date.now() - began });
      if (answer === '-') throw new TypeError('Failed to fetch');
    },
  };
}

/** Starts a wait and counts what it says, with `ended` set once it is over. */
function wait(url: string, script: string, signal?: AbortSignal) {
  const host = scripted(script);
  const seen = { waiting: 0, overdue: 0, ended: false };
  const done = waitUntilHostAnswers(url, {
    probe: host.probe, signal, onWaiting: () => { seen.waiting++; }, onOverdue: () => { seen.overdue++; },
  }).then(() => { seen.ended = true; });
  return { ...host, seen, done };
}

describe('waitUntilHostAnswers', () => {
  it('enters a host that is up in about a second, showing no wait', async () => {
    const { asked, seen, done } = wait(APP, '+');
    await vi.runAllTimersAsync();
    await done;
    expect(asked.map((a) => a.at), 'it asks several times, a short gap apart').toEqual([0, ANSWER_GAP_MS, 2 * ANSWER_GAP_MS]);
    expect(asked.at(-1)!.at).toBeLessThan(1000);
    expect(seen).toEqual({ waiting: 0, overdue: 0, ended: true });
  });

  it('keeps asking while the host misses, and says so once', async () => {
    const { asked, seen, done } = wait(APP, '---+');
    await vi.runAllTimersAsync();
    await done;
    expect(asked, 'three misses, then the answers it takes').toHaveLength(3 + ANSWERS_IN_A_ROW);
    expect(asked[1]!.at, 'the gap after a miss').toBe(PROBE_INTERVAL_MS);
    expect(seen).toEqual({ waiting: 1, overdue: 0, ended: true });
  });

  it('starts the count again at a miss, so a host that answered and then failed is not entered', async () => {
    const { asked, seen, done } = wait(APP, '-++-+');
    await vi.runAllTimersAsync();
    await done;
    expect(asked, 'the two answers before the second miss count for nothing').toHaveLength(4 + ANSWERS_IN_A_ROW);
    expect(seen.waiting, 'the second miss is the same wait').toBe(1);
  });

  it('says the wait has gone wrong after ten minutes, once, and goes on asking', async () => {
    const { asked, seen, done } = wait(APP, '-'.repeat(OVERDUE_MS / PROBE_INTERVAL_MS + 10) + '+');
    await vi.advanceTimersByTimeAsync(OVERDUE_MS - 1);
    expect(seen.overdue, 'not before ten minutes').toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(seen.overdue, 'at ten minutes').toBe(1);
    const askedBy = asked.length;
    await vi.runAllTimersAsync();
    await done;
    expect(asked.length, 'it goes on asking').toBeGreaterThan(askedBy);
    expect(seen).toEqual({ waiting: 1, overdue: 1, ended: true });
  });

  it("asks the destination's origin, not the page it is going to", async () => {
    const { asked, done } = wait(`${APP}?create`, '+');
    await vi.runAllTimersAsync();
    await done;
    expect(new Set(asked.map((a) => a.origin))).toEqual(new Set(['https://crm.acme.lumenize.dev']));
  });

  it("enters a relative URL at once, since it is on the page's own host", async () => {
    const { asked, seen, done } = wait('/auth/signup', '-');
    await done;
    expect(asked).toEqual([]);
    expect(seen.ended).toBe(true);
  });

  it('asks and says nothing more once the page has gone', async () => {
    const gone = new AbortController();
    const { asked, seen } = wait(APP, '-', gone.signal);
    await vi.advanceTimersByTimeAsync(PROBE_INTERVAL_MS);
    expect(asked, 'still asking while the page is here').toHaveLength(2);
    gone.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(seen.ended, 'the wait ends at once').toBe(true);
    await vi.advanceTimersByTimeAsync(2 * OVERDUE_MS);
    expect(asked, 'no probe after the page went').toHaveLength(2);
    expect(seen.overdue, 'and nothing said ten minutes on').toBe(0);
  });

  it('says nothing of a miss that lands after the page has gone', async () => {
    // A page starts its seconds in `onWaiting`. One unmounted while its first probe was in flight
    // would otherwise start a ticker its `onUnmounted` had already passed over.
    const gone = new AbortController();
    const asked: string[] = [];
    let waits = 0;
    await waitUntilHostAnswers(APP, {
      signal: gone.signal, onWaiting: () => { waits++; },
      probe: async (origin) => { asked.push(origin); gone.abort(); throw new TypeError('Failed to fetch'); },
    });
    expect(asked, 'the one probe in flight ran').toHaveLength(1);
    expect(waits, 'a miss after the page went shows no wait').toBe(0);
  });
});
