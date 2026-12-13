// SPIKE: the official SDK's client against the Worker above, in workerd.
import { SELF } from 'cloudflare:test';
import { expect, it, vi } from 'vitest';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

const fetch: typeof globalThis.fetch = (input, init) => SELF.fetch(input, init);
const listeners = async () => (await fetch('https://example.com/listeners')).json<number>();

it('tells a listening client of a change the Durable Object made, and tells the object when the client goes', async () => {
  const client = new Client({ name: 'test', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
  await client.connect(new StreamableHTTPClientTransport(new URL('https://example.com/mcp'), { fetch }));

  const updated: string[] = [];
  client.setNotificationHandler('notifications/resources/updated', (notification) => void updated.push(notification.params.uri));
  const subscription = await client.listen({ resourceSubscriptions: ['counter://value'] });
  expect(await listeners()).toBe(1);

  const bumped = await client.callTool({ name: 'increment', arguments: {} });
  expect(bumped.content).toEqual([{ type: 'text', text: '1' }]);
  await vi.waitFor(() => expect(updated).toEqual(['counter://value']), { timeout: 5000 });
  const read = await client.readResource({ uri: 'counter://value' });
  expect(read.contents[0]).toMatchObject({ text: '1' });

  await subscription.close();
  // The Worker learns that the client has gone when it next writes to the stream: here the next
  // change, and in production the SDK's keepalive every 15 s at the latest.
  await vi.waitFor(async () => {
    await client.callTool({ name: 'increment', arguments: {} });
    expect(await listeners()).toBe(0);
  }, { timeout: 5000 });
  expect(updated).toEqual(['counter://value']);
  await client.close();
});
