// The Worker's half, in workerd: a socket's messages as an event stream, read back with the
// client's reader.
import { describe, expect, it } from 'vitest';
import { sseFromSocket } from '../../src/index';
import { sseData } from '../../src/client';

function pair() {
  const { 0: near, 1: far } = new WebSocketPair();
  far.accept();
  return { near, far };
}

async function take(data: AsyncGenerator<string>, count: number): Promise<string[]> {
  const taken: string[] = [];
  while (taken.length < count) {
    const { value, done } = await data.next();
    if (done) break;
    taken.push(value);
  }
  return taken;
}

describe('sseFromSocket', () => {
  it("writes the opening data, then each of the socket's messages, and the closing data when the far end closes", async () => {
    const { near, far } = pair();
    const response = sseFromSocket(near, { opening: ['hello', 'ready'], closing: 'bye' });
    expect(response.headers.get('Content-Type')).toBe('text/event-stream');
    far.send('one');
    far.send('two\nlines');
    far.send(new Uint8Array([1, 2]));
    far.send('three');
    far.close(1000, 'done');
    const data: string[] = [];
    for await (const event of sseData(response.body!)) data.push(event);
    // Binary is not carried, and a line break in a message survives the trip.
    expect(data).toEqual(['hello', 'ready', 'one', 'two\nlines', 'three', 'bye']);
  });

  it('writes a heartbeat only once the stream has been quiet for the interval', async () => {
    const { near, far } = pair();
    const response = sseFromSocket(near, { heartbeat: { ms: 300, data: 'beat' } });
    const data = sseData(response.body!);
    const began = Date.now();
    // Messages keep the stream from going quiet for the first 400 ms.
    const talking = setInterval(() => far.send('talk'), 100);
    setTimeout(() => clearInterval(talking), 400);
    const events: { data: string; at: number }[] = [];
    while (events.filter((event) => event.data === 'beat').length < 2) events.push({ data: (await data.next()).value as string, at: Date.now() - began });
    const beats = events.filter((event) => event.data === 'beat');
    expect(events.findIndex((event) => event.data === 'beat')).toBeGreaterThanOrEqual(3);
    expect(beats[0].at).toBeGreaterThanOrEqual(590);
    expect(beats[1].at - beats[0].at).toBeGreaterThanOrEqual(290);
    await data.return();
  });

  it('closes the socket when the client goes away, and writes nothing more', async () => {
    const { near, far } = pair();
    const closed = new Promise<CloseEvent>((resolve) => far.addEventListener('close', resolve));
    const response = sseFromSocket(near, { opening: ['hello'], closing: 'bye' });
    const data = sseData(response.body!);
    expect(await take(data, 1)).toEqual(['hello']);
    await data.return();
    expect((await closed).code).toBe(1000);
  });
});
