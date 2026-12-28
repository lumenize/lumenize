/** `POST` a route of the platform host with a JSON body, as each of the auth pages does. */
export function post(path: string, body: object = {}): Promise<Response> {
  return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

/** What an auth page says when a request of its own met no answer at all. */
export const UNREACHABLE = 'Could not reach the server. Try again.';
