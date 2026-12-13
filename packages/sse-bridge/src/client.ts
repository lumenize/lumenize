// The client's half: reading a `text/event-stream` body, and holding a stream open by opening
// another whenever one ends. It needs only `ReadableStream` and timers, so it runs in a browser,
// in Node and in a Worker.

/**
 * Each event's data, until the body ends or `signal` aborts. Either way the body is cancelled, so
 * the server hears that the client has gone even where `fetch` itself does not pass the abort on.
 */
export async function* sseData(body: ReadableStream<Uint8Array>, signal?: AbortSignal): AsyncGenerator<string, void, undefined> {
  const reader = body.getReader();
  const cancel = () => void reader.cancel().catch(() => undefined);
  if (signal?.aborted) cancel();
  signal?.addEventListener('abort', cancel);
  const decoder = new TextDecoder();
  let buffer = '';
  // A CR that ends a chunk, held until the next shows whether an LF follows it.
  let held = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      let text = held + decoder.decode(value, { stream: true });
      held = text.endsWith('\r') ? '\r' : '';
      if (held) text = text.slice(0, -1);
      // The blank line that ends an event may straddle two chunks, so the search starts one back.
      let from = Math.max(0, buffer.length - 1);
      buffer += text.replaceAll('\r\n', '\n');
      let end: number;
      while ((end = buffer.indexOf('\n\n', from)) >= 0) {
        const lines = buffer.slice(0, end).split('\n');
        buffer = buffer.slice(end + 2);
        from = 0;
        const data = lines.filter((line) => line.startsWith('data:')).map((line) => line.slice(line.startsWith('data: ') ? 6 : 5));
        if (data.length > 0) yield data.join('\n');
      }
    }
  } finally {
    signal?.removeEventListener('abort', cancel);
    await reader.cancel().catch(() => undefined);
  }
}

// Waits `ms`, or until `signal` aborts.
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });
}

// Calls `onQuiet` once `ms` have passed with nothing heard. `heard()` starts the wait again, and
// costs only a clock read, so it can be called for every message.
function quietTimer(ms: number, onQuiet: () => void): { heard(): void; stop(): void } {
  let last = Date.now();
  const check = () => {
    const left = last + ms - Date.now();
    if (left <= 0) onQuiet();
    else timer = setTimeout(check, left);
  };
  let timer = setTimeout(check, ms);
  return {
    heard: () => {
      last = Date.now();
    },
    stop: () => clearTimeout(timer),
  };
}

export interface HoldOpenOptions<T> {
  /** Opens one stream. Aborting `signal` must end it. */
  open(signal: AbortSignal): AsyncIterable<T>;
  /**
   * Called with each message of each stream. Calling `stream.established()` says the stream is
   * working, so the next wait starts from the shortest again. With `quietMs`, the stream is
   * given up on, and another opened, once nothing has arrived for that long. A stream's first
   * `quietMs` is the one that counts.
   */
  onMessage(message: T, stream: { established(quietMs?: number): void }): void;
  /** Called before each wait to open another stream, whether the last one opened or not. */
  onRetry?(): void;
  /** Whether an error a stream ended with means another would end the same way. No error does unless given. */
  isFinal?(error: unknown): boolean;
  /** The first and the longest wait before opening another stream. 1 and 30 seconds unless given. */
  reconnect?: { minMs: number; maxMs: number };
  /** Aborting it ends the stream that is open, and opens no other. */
  signal: AbortSignal;
}

/**
 * Holds a stream open: opens one, and opens another when it ends, however it ends. The wait
 * before each doubles from the first to the longest until a stream is established, and is a
 * random part of that, so many clients cut off together do not all come back together. It
 * resolves when `signal` aborts, and rejects with an error that `isFinal`.
 */
export async function holdOpen<T>({ open, onMessage, onRetry, isFinal = () => false, reconnect, signal }: HoldOpenOptions<T>): Promise<void> {
  const { minMs, maxMs } = reconnect ?? { minMs: 1000, maxMs: 30_000 };
  let failures = 0;
  while (!signal.aborted) {
    // One stream's own abort, so a quiet stream can be given up on while the rest goes on.
    const attempt = new AbortController();
    const giveUp = () => attempt.abort();
    signal.addEventListener('abort', giveUp);
    let quiet: ReturnType<typeof quietTimer> | undefined;
    const stream = {
      established(quietMs?: number) {
        failures = 0;
        if (quietMs !== undefined) quiet ??= quietTimer(quietMs, giveUp);
      },
    };
    try {
      for await (const message of open(attempt.signal)) {
        quiet?.heard();
        onMessage(message, stream);
      }
    } catch (error) {
      if (!attempt.signal.aborted && isFinal(error)) throw error;
    } finally {
      quiet?.stop();
      signal.removeEventListener('abort', giveUp);
    }
    if (signal.aborted) return;
    onRetry?.();
    const ceiling = Math.min(maxMs, minMs * 2 ** failures++);
    await sleep(ceiling / 2 + Math.random() * (ceiling / 2), signal);
  }
}
