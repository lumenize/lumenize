// The documented example, end to end in workerd: a listener's stream through the Worker to a
// Room that accepted a hibernating socket. website/docs/sse-bridge/index.md shows the client
// code below with @check-example.
import { SELF } from 'cloudflare:test';
import { describe, expect, it, vi } from 'vitest';
import { holdOpen, sseData } from '@lumenize/sse-bridge/client';

// The example calls `fetch`. Here that is the Worker under test.
const fetch: typeof globalThis.fetch = (input, init) => SELF.fetch(input, init);

// Each test has a Room of its own.
const roomUrl = () => `https://example.com/${crypto.randomUUID()}`;

async function say(url: string, text: string): Promise<number> {
  const answer = await fetch(url, { method: 'POST', body: text });
  return (await answer.json<{ listeners: number }>()).listeners;
}

describe('the room', () => {
  it('carries what the Room says to a listener, and tells the Room when the listener goes', async () => {
    const url = roomUrl();
    const stop = new AbortController();
    const response = await fetch(url, { signal: stop.signal });
    expect(response.headers.get('Content-Type')).toBe('text/event-stream');
    const data = sseData(response.body!, stop.signal);
    expect((await data.next()).value).toBe('{"type":"hello"}');

    expect(await say(url, 'first\nsecond')).toBe(1);
    expect((await data.next()).value).toBe('first\nsecond');

    stop.abort();
    expect((await data.next()).done).toBe(true);
    // The Worker closed the socket, so the Room has no listener left.
    await vi.waitFor(async () => expect(await say(url, 'anyone?')).toBe(0), { timeout: 5000 });
  });

  it('holds a stream open across the Room closing it', async () => {
    const url = roomUrl();
    const heard: string[] = [];
    let retries = 0;
    const log = (message: string) => void (message === 'reconnecting' && retries++);
    const show = (message: { type?: string; text?: string }) => heard.push(message.type ?? message.text ?? '');
    const hears = (count: number) => vi.waitFor(() => expect(heard).toHaveLength(count), { timeout: 5000 });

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
      reconnect: { minMs: 20, maxMs: 100 },
      signal: stop.signal,
    });

    await hears(1);
    await say(url, '{"text":"one"}');
    await hears(2);
    await fetch(url, { method: 'DELETE' });
    // The Worker writes its closing data, the stream ends, and the client opens another.
    await hears(4);
    await say(url, '{"text":"two"}');
    await hears(5);

    stop.abort();
    await held;
    expect(heard).toEqual(['hello', 'one', 'bye', 'hello', 'two']);
    expect(retries).toBe(1);
  });
});
