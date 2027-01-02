/** `POST` a route of the platform host with a JSON body, as each of the auth pages does. */
export function post(path: string, body: object = {}): Promise<Response> {
  return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

/** What an auth page says when a request of its own met no answer at all. */
export const UNREACHABLE = 'Could not reach the server. Try again.';

/**
 * Read and discard a response body so the load completes.
 *
 * ⚠️ **Not hygiene — this is what stops a PHANTOM network error.** A `fetch` whose body is never
 * read leaves the load open for Chromium to cancel, which surfaces as `net::ERR_ABORTED` on a
 * request that actually succeeded. Anything watching the network then cannot tell it from a real
 * failure, which would force a blanket "ignore failed requests" filter and blind the very check
 * that catches a screen quietly 404ing its own bundle (`harness/scenarios/auth-pages-render.ts`).
 */
export const drain = (resp: Response) => resp.text().catch(() => { /* nothing to drain is fine */ });

/** An answer that is not a yes, worded for the person. `status` is absent when nothing answered. */
export interface Refusal { status?: number; error?: string; error_description: string }

/** The answer a `POST` met, or its refusal. It never throws, so a page has one way to hear a no. */
export async function answerTo<T = void>(path: string, body?: object): Promise<{ answer: T; refused?: undefined } | { answer?: undefined; refused: Refusal }> {
  try {
    const resp = await post(path, body);
    if (resp.ok) return { answer: (resp.status === 204 ? undefined : await resp.json()) as T };
    const said = await resp.json().catch(() => ({})) as Partial<Refusal>;
    return { refused: { error_description: 'Something went wrong. Try again.', ...said, status: resp.status } };
  } catch {
    return { refused: { error_description: UNREACHABLE } };
  }
}
