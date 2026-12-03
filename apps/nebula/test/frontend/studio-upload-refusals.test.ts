/**
 * A refused picture upload rejects by what the server said (ADR-026): a 429 or a 5xx with `status`
 * and `retryable: true`, any other unmapped status with `status` alone, and a 401 after the Client
 * minted afresh and tried again with `LoginRequiredError`.
 *
 * In this lane, with the `fetch` the Client's config takes, because the real server answers a 5xx,
 * or a 401 after a fresh mint, only when something is broken. `hosts-and-frames` drives a refusal
 * the server makes on purpose, an empty picture, on the running stack.
 */
import { describe, it, expect } from 'vitest';
import { StudioClient } from '../../src/studio-client';

/** A socket that never opens: the upload is an HTTP call, and nothing here needs the mesh. */
class ClosedSocket {
  static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
  readyState = 0;
  onopen: unknown = null; onclose: unknown = null; onerror: unknown = null; onmessage: unknown = null;
  constructor(_url: string, _protocols?: string | string[]) {}
  send(): void {}
  close(): void { this.readyState = 3; }
}

const PAGE = 'https://studio.example';
const PLATFORM = 'https://platform.example';

/**
 * A token the Client can read the claims of. ADR-009 rung 3, justified: nothing here reaches a
 * server, so nothing checks a signature, and the Client reads only `sub` before it retries.
 */
const unsignedToken = (claims: Record<string, unknown>) =>
  ['{"alg":"EdDSA","typ":"JWT"}', JSON.stringify(claims)]
    .map((part) => btoa(part).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''))
    .concat('unsigned').join('.');

/** A Studio client whose every upload is answered `status`, and whose refresh mints a token. */
function clientAnswering(status: number): StudioClient {
  const fetchFn = (async (url: string | URL | Request) => {
    if (String(url).startsWith(`${PLATFORM}/auth/refresh-token`)) {
      return new Response(JSON.stringify({ access_token: unsignedToken({ sub: 'user' }) }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: 'refused', error_description: `answered ${status}` }), { status });
  }) as typeof fetch;
  return new StudioClient({
    baseUrl: PAGE, platformOrigin: PLATFORM, accessToken: 'opaque-token', instanceName: 'user.tab1',
    WebSocket: ClosedSocket as unknown as typeof WebSocket, fetch: fetchFn,
  });
}

const refusalOf = (client: StudioClient) =>
  client.uploadProfilePicture(new Blob(['x'], { type: 'image/png' })).then(
    () => { throw new Error('the upload resolved'); },
    (e: Error & { status?: number; retryable?: boolean }) => e,
  );

describe('a refused picture upload', () => {
  // Mutation: take 429 out of what a retry can help → its row reds; leave `status` off → all red.
  it.each([500, 503, 429])('answered %i rejects with that status and retryable', async (status) => {
    const client = clientAnswering(status);
    const err = await refusalOf(client);
    expect([err.status, err.retryable, err.message]).toEqual([status, true, `answered ${status}`]);
    client[Symbol.dispose]();
  });

  // Mutation: mark every unmapped status retryable → red.
  it('answered 404 rejects with that status and no retryable', async () => {
    const client = clientAnswering(404);
    const err = await refusalOf(client);
    expect(err.status).toBe(404);
    expect('retryable' in err).toBe(false);
    client[Symbol.dispose]();
  });

  // The first 401 makes `authedFetch` mint afresh and try again; a second means no session.
  // Mutation: map a 401 as any unmapped status → the name reds.
  it('answered 401 on both tries rejects with LoginRequiredError', async () => {
    const client = clientAnswering(401);
    const err = await refusalOf(client);
    expect(err.name).toBe('LoginRequiredError');
    client[Symbol.dispose]();
  });

  // Mutation: take any one status out of the named list → its row reds.
  it.each([400, 403, 413, 415])('answered %i rejects with InvalidArgumentError carrying the server\'s code', async (status) => {
    const client = clientAnswering(status);
    const err = await refusalOf(client) as Error & { code?: string };
    expect([err.name, err.code, err.message]).toEqual(['InvalidArgumentError', 'refused', `answered ${status}`]);
    client[Symbol.dispose]();
  });
});
