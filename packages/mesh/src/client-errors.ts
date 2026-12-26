/**
 * The Errors a Client makes itself, for a call that could not finish (ADR-026). A page tells them
 * apart by `err.name`, and reads `err.retryable`, which is `true` when the same call may succeed
 * later with nothing changed and absent otherwise, as Cloudflare's runtime marks a transient
 * failure. Where the web already names a failure, the Client uses that name:
 *
 * - `TimeoutError`, `retryable`: no answer came in time. The call may or may not have run.
 * - `QuotaExceededError`, `retryable`: the Client already held its limit of unsent calls.
 * - `AbortError`: the caller's `AbortSignal` fired, or the Client stopped while the call waited.
 * - `NetworkError`, `retryable`: an authed HTTP call got no response.
 * - `InvalidArgumentError`: the page asked for something the method refuses. A Client's host makes
 *   this one too, for a frame naming a target it cannot read.
 *
 * Each the Client makes is an `Error`, not a `DOMException`, so `instanceof Error` holds. An abort
 * by the caller's own signal rejects with that signal's reason, as `fetch` does.
 */

/** An Error carrying the name a page branches on, and `retryable: true` when a retry can help. */
export type ClientError = Error & { retryable?: true };

/**
 * The page asked for something the method refuses: an argument it cannot use, or a call it cannot
 * make in the state it is in. A retry with the same arguments fails the same way, so it carries no
 * `retryable`. `code` names the refusal where the server gave one, such as `too_large`.
 */
export class InvalidArgumentError extends Error {
  name = 'InvalidArgumentError';
  // `declare`, so a refusal with no code carries no `code` key at all.
  declare readonly code?: string;

  constructor(message: string, options?: { code?: string; cause?: unknown }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    if (options?.code !== undefined) (this as { code?: string }).code = options.code;
  }
}

function namedError(name: string, message: string, retryable: boolean, cause?: unknown): ClientError {
  const error: ClientError = new Error(message, cause === undefined ? undefined : { cause });
  error.name = name;
  if (retryable) error.retryable = true;
  return error;
}

/**
 * No answer came within the call's timeout. It carries `retryable: true`, and the call may have run
 * anyway, so only an idempotent call is safe to repeat. The one way a timeout is made, for a
 * `callAsync`'s own timeout and for any queue a Client library arms beside it.
 */
export function createTimeoutError(message: string): ClientError {
  return namedError('TimeoutError', message, true);
}

/**
 * A limit was reached, so this call was refused before it did anything. The Client's own full send
 * queue empties once the socket is back, so its refusal carries `retryable: true`; a limit only the
 * caller can lift, such as a host's cap on live queries, passes `false`.
 */
export function createQuotaExceededError(message: string, retryable = true): ClientError {
  return namedError('QuotaExceededError', message, retryable);
}

/** The call was cut off before its answer came: the Client stopped, or was disconnected. */
export function createAbortError(message: string): ClientError {
  return namedError('AbortError', message, false);
}

/** An authed HTTP call got no response, or its session's refresh failed for a reason not the session's. */
export function createNetworkError(message: string, cause?: unknown): ClientError {
  return namedError('NetworkError', message, true, cause);
}

/** `err` as an {@link InvalidArgumentError}: itself when it already is one, else wrapped with its message. */
export function asInvalidArgument(err: unknown): InvalidArgumentError {
  // `instanceof` is safe here, unlike across the mesh: every caller hands this an error thrown in
  // its own module graph, never one decoded from a wire, so its class is this module's own.
  if (err instanceof InvalidArgumentError) return err;
  return new InvalidArgumentError(err instanceof Error ? err.message : String(err), { cause: err });
}
