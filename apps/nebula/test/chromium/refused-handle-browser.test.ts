/**
 * A subscribe the page refuses returns a handle whose Promise has already rejected (ADR-026), and a
 * page that never awaits it hears an unhandled rejection, once, as it would for any refusal it
 * ignored. A failure nobody handles is loud.
 *
 * In the `chromium` project because only a browser raises `unhandledrejection`; jsdom never does.
 * The Client is a real `NebulaClient` on the lane's signed-in page, and the selector is refused in
 * the page, before anything is sent.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { NebulaClient, ROOT_NODE_ID } from '@lumenize/resources/frontend';
import { pageEndpoints } from './factory-harness';

let heard: unknown[] = [];
const listen = (e: PromiseRejectionEvent) => { heard.push(e.reason); };
afterEach(() => { window.removeEventListener('unhandledrejection', listen); });

describe('a refused handle nobody awaits', () => {
  // Mutation: attach a `.catch` to a refused handle's `ready` inside the Client → nothing is heard.
  it('fires the page\'s unhandledrejection once, naming the refusal', async () => {
    heard = [];
    window.addEventListener('unhandledrejection', listen);
    const { baseUrl, platformOrigin } = pageEndpoints();
    const client = new NebulaClient({ baseUrl, platformOrigin, ontologyVersion: 'v1' });
    try {
      // A filter naming a path the call's clause fixes is refused in the tab.
      const handle = client.resources.subscribeCurrent({ typeName: 'todo', nodeId: ROOT_NODE_ID, filter: { 'meta.deleted': true } });
      await new Promise((r) => setTimeout(r, 300));
      expect(heard.map((e) => (e as Error).name)).toEqual(['QueryError']);
      // Disposing a refused handle does nothing, and throws nothing.
      expect(() => handle[Symbol.dispose]()).not.toThrow();
    } finally {
      client[Symbol.dispose]();
    }
  });
});
