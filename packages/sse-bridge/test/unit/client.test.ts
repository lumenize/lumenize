// The client's half, in Node: a stream held open across drops, with real waits.
import { describe, expect, it } from 'vitest';
import { holdOpen, sseData, type HoldOpenOptions } from '../../src/client';

/** Streams that each yield their messages and then end, throw, or hang until aborted. */
function streams(...scripts: { messages?: string[]; then?: 'end' | 'hang' | Error }[]) {
  const opened: number[] = [];
  const aborted: boolean[] = [];
  const open: HoldOpenOptions<string>['open'] = async function* (signal) {
    const index = opened.push(Date.now()) - 1;
    const { messages = [], then = 'end' } = scripts[index] ?? { then: 'hang' };
    yield* messages;
    if (then instanceof Error) throw then;
    if (then === 'hang') {
      await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()));
      aborted[index] = true;
    }
  };
  return { open, opened, aborted };
}

const gaps = (times: number[]) => times.slice(1).map((time, index) => time - times[index]);

describe('holdOpen', () => {
  it('opens another stream when one ends, and waits longer after each that was never established', async () => {
    const stop = new AbortController();
    const { open, opened } = streams({}, { then: new Error('lost') }, {}, {}, { messages: ['up'] }, {}, { then: 'hang' });
    const heard: string[] = [];
    let drops = 0;
    const held = holdOpen({
      open,
      onMessage: (message, stream) => {
        heard.push(message);
        stream.established();
      },
      onRetry: () => drops++,
      reconnect: { minMs: 40, maxMs: 160 },
      signal: stop.signal,
    });
    await expect.poll(() => opened.length, { timeout: 3000 }).toBe(7);
    stop.abort();
    await held;
    const [first, second, third, fourth, afterUp, next] = gaps(opened);
    // Each wait is the upper half of a ceiling that doubles: 40, 80, 160, and then no more than 160.
    expect(first).toBeGreaterThanOrEqual(19);
    expect(first).toBeLessThan(75);
    expect(second).toBeGreaterThanOrEqual(39);
    expect(third).toBeGreaterThanOrEqual(79);
    expect(fourth).toBeGreaterThanOrEqual(79);
    expect(fourth).toBeLessThan(260);
    // The fifth stream was established, so the wait after it starts from the shortest again.
    expect(afterUp).toBeLessThan(75);
    expect(next).toBeGreaterThanOrEqual(39);
    expect(heard).toEqual(['up']);
    expect(drops).toBe(6);
  });

  it('gives up on a stream that goes quiet, and opens another', async () => {
    const stop = new AbortController();
    const { open, opened, aborted } = streams({ messages: ['active'], then: 'hang' }, { messages: ['active'], then: 'hang' });
    const held = holdOpen({ open, onMessage: (_message, stream) => stream.established(150), reconnect: { minMs: 10, maxMs: 10 }, signal: stop.signal });
    await expect.poll(() => opened.length, { timeout: 2000 }).toBe(2);
    expect(opened[1] - opened[0]).toBeGreaterThanOrEqual(149);
    expect(aborted[0]).toBe(true);
    stop.abort();
    await held;
    expect(aborted[1]).toBe(true);
  });

  it('rejects with an error that is final, and opens no other stream', async () => {
    const refused = new Error('Forbidden');
    const { open, opened } = streams({ then: new Error('lost') }, { then: refused }, {});
    const held = holdOpen({ open, onMessage: () => undefined, isFinal: (error) => error === refused, reconnect: { minMs: 5, maxMs: 5 }, signal: new AbortController().signal });
    await expect(held).rejects.toBe(refused);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(opened).toHaveLength(2);
  });

  it('resolves when its signal aborts during a wait', async () => {
    const stop = new AbortController();
    const { open, opened } = streams({}, {});
    const held = holdOpen({ open, onMessage: () => undefined, reconnect: { minMs: 60_000, maxMs: 60_000 }, signal: stop.signal });
    await expect.poll(() => opened.length).toBe(1);
    stop.abort();
    await held;
    expect(opened).toHaveLength(1);
  });
});

describe('sseData', () => {
  function bodyOf(...chunks: string[]): ReadableStream<Uint8Array> {
    const encoder = new TextEncoder();
    return new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    });
  }
  async function all(body: ReadableStream<Uint8Array>): Promise<string[]> {
    const data: string[] = [];
    for await (const event of sseData(body)) data.push(event);
    return data;
  }

  it("yields each event's data, joins its data lines, and skips comments, other fields and an event with no data", async () => {
    expect(await all(bodyOf('data: one\n\n', ': a comment\n\n', 'event: x\nid: 7\ndata:two\ndata: lines\n\n', 'data: three\n\n'))).toEqual(['one', 'two\nlines', 'three']);
  });

  it('reads an event whose end falls between two chunks, wherever the cut is', async () => {
    const text = 'data: one\n\ndata: two\r\n\r\ndata: three\n\n';
    for (let cut = 1; cut < text.length; cut++) {
      expect({ cut, data: await all(bodyOf(text.slice(0, cut), text.slice(cut))) }).toEqual({ cut, data: ['one', 'two', 'three'] });
    }
  });

  it('cancels the body when its signal aborts', async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => controller.enqueue(new TextEncoder().encode('data: one\n\n')),
      cancel: () => void (cancelled = true),
    });
    const stop = new AbortController();
    const data = sseData(body, stop.signal);
    expect((await data.next()).value).toBe('one');
    stop.abort();
    expect((await data.next()).done).toBe(true);
    expect(cancelled).toBe(true);
  });
});
