/**
 * The Node twin of Studio's `HostWait`: waiting for a host to be ready before connecting to it. Pure,
 * so the Node lane tests it without the Worker graph `harness.ts` pulls in.
 */
import { waitUntilHostAnswers } from '../../../nebula-studio-ui/src/host-wait';

/**
 * How long a page may take to arrive at an app's host it just made: long enough, on a deployed
 * target, to wait out the certificate {@link waitForHost} describes, and 30 s locally, where it
 * answers at once. For a `waitForURL` behind a count-up.
 */
export const NEW_HOST_TIMEOUT_MS = process.env.HARNESS_TARGET_URL !== undefined ? 360_000 : 30_000;

/** The hosts this process has found ready. A scenario connects to one many times, and only the first
 *  connection has a certificate to wait for, so each later one asks once. */
const foundReady = new Set<string>();

/** One probe, on a connection of its own, so each asks the edge again as a new visitor would. */
async function probeFresh(origin: string): Promise<void> {
  const res = await fetch(`${origin}/`, { method: 'HEAD', headers: { connection: 'close' }, signal: AbortSignal.timeout(5_000) });
  await res.body?.cancel();
}

/**
 * Resolve once `url`'s host is ready, by the rule the pages follow (`host-wait.ts`): several answers
 * in a row. On a deployed target a new app's host fails its TLS handshake until the app's certificate
 * pack is active, two and a half to four minutes after the app is created; a local host answers every
 * probe. Throws naming the host if it is not ready within `timeoutMs`.
 */
export async function waitForHost(
  url: string,
  opts: { probe?: (origin: string) => Promise<unknown>; timeoutMs?: number } = {},
): Promise<void> {
  const origin = new URL(url).origin;
  if (!opts.probe && foundReady.has(origin)) {
    try { await probeFresh(origin); return; } catch { foundReady.delete(origin); }
  }
  const probe = opts.probe ?? probeFresh;
  const signal = AbortSignal.timeout(opts.timeoutMs ?? 360_000);
  let miss: Error | undefined;
  await waitUntilHostAnswers(url, {
    signal,
    probe: async (o) => {
      try { await probe(o); } catch (e) { miss = e as Error; throw e; }
    },
  });
  if (signal.aborted) throw new Error(`${origin} never answered: ${miss?.message ?? 'no probe came back'}`, { cause: miss });
  if (!opts.probe) foundReady.add(origin);
}
