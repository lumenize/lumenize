---
title: "SSE Bridge"
description: "Server-sent events from a Durable Object that sleeps: SSE to the client, a hibernating WebSocket to the object, and a client stream that opens itself again"
---

# SSE Bridge

De✨light✨ful server-sent events from a Durable Object that sleeps between them.

A Durable Object that holds a client's event stream open stays in memory for as long as the stream does, and is billed for it. Only a WebSocket lets an object hibernate. `@lumenize/sse-bridge` puts a Worker between the two:

```
client  ── SSE ──►  Worker  ── hibernating WebSocket ──►  Durable Object
```

The Worker holds the client's stream and writes every heartbeat. The object accepts one WebSocket for each stream with the hibernation API, so it sleeps until it has something to say.

## Features

- **The object sleeps while streams are open**: an idle stream never wakes it, because the Worker writes the heartbeats
- **Plain SSE for the client**: `fetch` or `EventSource`, any method, any headers, no WebSocket in the browser
- **A stream that opens itself again**: the client half backs off, spreads reconnects out, and notices a connection that died silently
- **Zero dependencies**: 200 lines over `WebSocket`, `ReadableStream`, `TextEncoder` and timers
- **Protocol-agnostic**: it carries strings. What they mean is yours, be it chat, MCP notifications or progress

## Installation

```bash
npm install @lumenize/sse-bridge
```

## What it saves

Measured on Cloudflare on 2026-12-12: ten idle streams held open for seven minutes, with the object's billed time taken from Cloudflare's analytics.

| How the stream reaches the object | Object billed as active | Object slept? |
|---|---|---|
| SSE over a hibernating WebSocket (this package) | 0.10 s | yes |
| SSE over Workers RPC | 431 s | no |

The Worker in the middle adds about 12 ms at the median over a WebSocket straight to the object. The Worker is billed for CPU time only, so a stream it holds open while nothing is written costs close to nothing.

## The Worker's half

The Worker asks the object for a WebSocket and answers its client with `sseFromSocket`:

```typescript @check-example('packages/sse-bridge/test/for-docs/room.ts')
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    // One Room for each path: /lobby, /kitchen.
    const room = env.ROOM.get(env.ROOM.idFromName(new URL(request.url).pathname));
    // ...
    const answer = await room.fetch(new Request(request.url, { headers: { Upgrade: 'websocket' } }));
    if (!answer.webSocket) return answer;
    return sseFromSocket(answer.webSocket, {
      opening: ['{"type":"hello"}'],
      heartbeat: { ms: 30_000, data: '{"type":"heartbeat"}' },
      closing: '{"type":"bye"}',
    });
  },
} satisfies ExportedHandler<Env>;
```

- **Each text message on the socket becomes one event.** A line break in a message becomes a second `data:` line, so it survives the trip. Binary messages are not carried.
- **`opening`** is written before any message, one event for each string.
- **`heartbeat`** is written whenever nothing has been written for `ms`. The Worker writes it, so the object stays asleep.
- **`closing`** is written last when the object closes the socket.
- **A client that goes away closes the socket**, which is how the object hears of it.

Authenticate the request in the Worker before you ask the object for a socket, or pass the request's headers along and let the object refuse. An answer without a socket goes back to the client as it is.

## The Durable Object's side

The object needs nothing from this package. It accepts the socket with the hibernation API and sends text:

```typescript @check-example('packages/sse-bridge/test/for-docs/room.ts')
export class Room extends DurableObject<Env> {
  // The Worker asks for a socket, and the object accepts it with the hibernation API.
  override fetch(): Response {
    const { 0: toWorker, 1: mine } = new WebSocketPair();
    this.ctx.acceptWebSocket(mine);
    return new Response(null, { status: 101, webSocket: toWorker });
  }

  // Wakes the object, writes to every listener, and lets it sleep again.
  say(text: string): number {
    const listeners = this.ctx.getWebSockets();
    for (const listener of listeners) listener.send(text);
    return listeners.length;
  }

  // Ends every listener's stream. Each gets the Worker's closing data first.
  close(): void {
    for (const listener of this.ctx.getWebSockets()) listener.close(1000, 'room closed');
  }

  // A listener went away: the Worker closed its socket.
  override webSocketClose(socket: WebSocket): void {
    socket.close();
  }
}
```

What a stream is about belongs in the socket's tags or its attachment, which survive hibernation: `this.ctx.acceptWebSocket(mine, ['room:lobby'])` and `mine.serializeAttachment({ since: 42 })`. Anything kept in a field of the class is gone when the object wakes.

## The client's half

`@lumenize/sse-bridge/client` reads the stream and keeps one open. It needs only `ReadableStream` and timers, so it runs in a browser, in Node.js and in a Worker.

```typescript @check-example('packages/sse-bridge/test/for-docs/room.test.ts')
import { holdOpen, sseData } from '@lumenize/sse-bridge/client';

const stop = new AbortController();
const held = holdOpen({
  open: async function* (signal) {
    const response = await fetch(url, { signal });
    yield* sseData(response.body!, signal);
  },
  onMessage(data, stream) {
    const message = JSON.parse(data);
    // Give up on the stream, and open another, after two heartbeats of silence.
    if (message.type === 'hello') stream.established(61_000);
    show(message);
  },
  onRetry: () => log('reconnecting'),
  // ...
  signal: stop.signal,
});
```

Here `url` is a Room's address, such as `https://example.com/lobby`. `holdOpen` resolves when `stop.abort()` is called.

- **`sseData(body, signal?)`** yields each event's data from a `text/event-stream` body. It reads any SSE response, not only this package's.
- **`holdOpen(options)`** opens a stream, and opens another when that one ends, however it ends.
  - **The wait before each new stream** doubles from 1 second to 30 until a stream is established, and is a random part of that. So many clients cut off together do not all come back together. `reconnect: { minMs, maxMs }` changes both ends.
  - **`stream.established(quietMs?)`** says the stream is working, which starts the waits from the shortest again. With `quietMs`, a stream that is silent that long is given up on. A dropped connection often says nothing, and this is what notices.
  - **`isFinal(error)`** says an error is not worth another try, as a `403` is not. `holdOpen` then rejects with it.
  - **`onRetry()`** is called before each wait.

The bridge does not replay what a client missed between two streams. Send the client what it needs to catch up in your own messages: the position it should resume from, or a signal to fetch the current state.

## API

### `sseFromSocket(socket, options?)`

From `@lumenize/sse-bridge`. Accepts `socket` and returns a `text/event-stream` `Response`.

| Option | Type | What it does |
|---|---|---|
| `opening` | `readonly string[]` | Data written as the stream opens, one event each |
| `heartbeat` | `{ ms: number; data: string }` | Data written whenever nothing has been written for `ms` |
| `closing` | `string` | Data written last when the far end closes the socket |

### `sseData(body, signal?)`

From `@lumenize/sse-bridge/client`. An async generator of each event's data. It ends when the body ends or `signal` aborts, and cancels the body either way.

### `holdOpen(options)`

From `@lumenize/sse-bridge/client`. Returns a promise that resolves when `signal` aborts, and rejects with an error that `isFinal`.

| Option | Type | What it does |
|---|---|---|
| `open` | `(signal: AbortSignal) => AsyncIterable<T>` | Opens one stream. Aborting `signal` must end it |
| `onMessage` | `(message: T, stream) => void` | Called with each message of each stream |
| `onRetry` | `() => void` | Called before each wait to open another stream |
| `isFinal` | `(error: unknown) => boolean` | Whether an error means another stream would end the same way. No error does unless given |
| `reconnect` | `{ minMs: number; maxMs: number }` | The first and the longest wait. 1 and 30 seconds unless given |
| `signal` | `AbortSignal` | Aborting it ends the open stream, and opens no other |
