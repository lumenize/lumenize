// The Worker's half: a WebSocket's messages as a `text/event-stream` response. A Worker opens
// the socket to a Durable Object, which accepts it with the hibernation API, and answers its
// client with the response this makes. The Worker holds the client's stream and writes every
// heartbeat, so the object sleeps between messages, and an idle stream never wakes it.

export interface SseOptions {
  /** Data written as the stream opens, before any message, one event each. */
  opening?: readonly string[];
  /** Data written whenever nothing has been written for `ms`. */
  heartbeat?: { ms: number; data: string };
  /** Data written last when the far end closes the socket. A client that goes away gets nothing. */
  closing?: string;
}

/**
 * A `text/event-stream` response that carries each text message of `socket` as one event's
 * data. It accepts the socket. The far end closing the socket ends the stream, and the client
 * going away closes the socket.
 */
export function sseFromSocket(socket: WebSocket, { opening = [], heartbeat, closing }: SseOptions = {}): Response {
  socket.accept();
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;
  let closed = false;

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      let quietSince = Date.now();
      const write = (data: string) => {
        if (closed) return;
        quietSince = Date.now();
        // A line break inside the data starts a new `data:` line, as the format asks.
        controller.enqueue(encoder.encode(`${data.split(/\r\n|\r|\n/).map((line) => `data: ${line}`).join('\n')}\n\n`));
      };
      const end = () => {
        if (closed) return;
        if (closing !== undefined) write(closing);
        closed = true;
        clearInterval(timer);
        controller.close();
      };
      for (const data of opening) write(data);
      if (heartbeat) {
        const { ms, data } = heartbeat;
        timer = setInterval(() => Date.now() - quietSince >= ms && write(data), Math.max(50, Math.floor(ms / 4)));
      }
      socket.addEventListener('message', (event) => typeof event.data === 'string' && write(event.data));
      socket.addEventListener('close', end);
      socket.addEventListener('error', end);
    },
    // The client aborted the request. The object forgets the stream when its socket closes.
    cancel() {
      closed = true;
      clearInterval(timer);
      try {
        socket.close(1000, 'client went away');
      } catch {
        // Already closed.
      }
    },
  });

  return new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' },
  });
}
