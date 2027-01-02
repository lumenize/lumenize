/**
 * Waiting for a new app's host to answer: one rule for when it is ready, which every wait follows,
 * the harness's (`apps/nebula/harness/lib/wait-for-host.ts`) included.
 *
 * Creating an app orders its certificate pack, and until the pack is active `crm.acme.lumenize.dev`
 * fails its TLS handshake. `.dev` is HSTS-preloaded, so a browser sent there shows an error with no
 * way past it, and a pack takes two and a half to four minutes. So the page that sends a person into
 * a new app polls the destination itself and leaves only once it answers: a `no-cors` request
 * rejects while the handshake fails and resolves once it succeeds. A page on the platform host holds
 * no token, so it could not ask the Galaxy about its pack, and the poll measures what the person
 * needs directly.
 *
 * **One answer is not enough.** Cloudflare's edge takes a certificate up a machine at a time, so a
 * new host can answer one connection and fail the next. The host counts as ready once it has
 * answered several times in a row, and one miss starts the count again.
 */

/** How many answers in a row make a host ready. */
export const ANSWERS_IN_A_ROW = 3;
/** The gap after an answer, short, so an app that has been up for weeks opens in about a second. */
export const ANSWER_GAP_MS = 300;
/** How long between probes while the host does not answer. */
export const PROBE_INTERVAL_MS = 2000;
/** A wait this long has gone wrong: a pack takes four minutes at most. It keeps asking all the same. */
export const OVERDUE_MS = 10 * 60_000;
/** Each probe's own bound, so a connection that hangs rather than failing still counts as a miss. */
const PROBE_TIMEOUT_MS = 5000;

/**
 * One probe of `origin`: resolves when its host answers, rejects while it does not.
 *
 * It sends credentials because a navigation does. Chromium keeps separate connections for requests
 * with credentials and without, so the page that followed a probe without them opened a connection of
 * its own, which met the failure the probe had not (measured 2026-12-28 against a deployed app: with
 * them, the navigation used the probe's connection). A scope's host holds no cookie of ours.
 */
export function probeHost(origin: string): Promise<unknown> {
  return fetch(`${origin}/`, { mode: 'no-cors', credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
}

/** `ms` of waiting, cut short when `signal` aborts. */
function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) { resolve(); return; }
    const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve(); };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done);
  });
}

/**
 * Resolves once `url`'s host is ready.
 *
 * `onWaiting` fires once, at the first probe that misses, so a page shows its wait only when there is
 * one. `onOverdue` fires once the wait has lasted {@link OVERDUE_MS}, and the probes go on. It then
 * resolves with `late` in place of `ready`: the page has said the setup went wrong, so going there takes
 * a press. When `signal` aborts, since the page that would show the wait has gone, it resolves with
 * neither and probes no further, and a probe still in flight that misses says nothing.
 */
export async function waitUntilHostAnswers(
  url: string,
  opts: { onWaiting?: () => void; onOverdue?: () => void; probe?: (origin: string) => Promise<unknown>; signal?: AbortSignal } = {},
): Promise<'ready' | 'late' | undefined> {
  const origin = new URL(url).origin;
  const probe = opts.probe ?? probeHost;
  let late = false;
  const overdue = setTimeout(() => { late = true; opts.onOverdue?.(); }, OVERDUE_MS);
  let answers = 0;
  let missed = false;
  while (!opts.signal?.aborted) {
    try {
      await probe(origin);
      if (++answers === ANSWERS_IN_A_ROW) break;
    } catch {
      if (opts.signal?.aborted) break;
      answers = 0;
      if (!missed) { missed = true; opts.onWaiting?.(); }
    }
    await pause(answers > 0 ? ANSWER_GAP_MS : PROBE_INTERVAL_MS, opts.signal);
  }
  clearTimeout(overdue);
  if (opts.signal?.aborted) return undefined;
  return late ? 'late' : 'ready';
}
