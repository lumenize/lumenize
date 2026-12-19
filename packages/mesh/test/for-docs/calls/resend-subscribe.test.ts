/**
 * `EditorClient` restores what a reconnect may have lost, as `lumenize-client.mdx` teaches it: each
 * new connection subscribes every open document again, whatever closed the last one.
 *
 * - **A document already answered is subscribed again.** A node whose push to the Client failed
 *   may have dropped its subscriber, and nothing tells the Client so. The socket here closes inside
 *   the grace period, with nothing lost, so only a restore on every connection sends it.
 * - **A subscribe sent just as a socket closes is sent again on the reconnect,** or a subscribe
 *   whose frame never reached the host would have no answer, ever. The Client's `WebSocket` drops
 *   the subscribe's frame and its host then closes the socket, which is what a socket dying under a
 *   just-sent frame looks like.
 * - **A document opened before the first connection is subscribed once, by that connection.** A
 *   subscribe sent while away would be queued, and the connection's own loop would send it again.
 *
 * Each user logs in on its workspace's page through Mesh's Registry (ADR-009 rung 2).
 */
import { it, expect, vi } from 'vitest';
import { env, runInDurableObject } from 'cloudflare:test';
import { Browser } from '@lumenize/testing';
import { EditorClient } from './editor-client.js';
import { loginAt, uniqueScope } from '../../support/login.js';

/** A WebSocket that, once armed, swallows the next `call` frame. */
function droppingNextCall(Base: typeof WebSocket): typeof WebSocket & { armed: boolean } {
  return class extends Base {
    static armed = false;
    override send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void {
      const ctor = this.constructor as unknown as { armed: boolean };
      if (ctor.armed && typeof data === 'string' && JSON.parse(data).type === 'call') {
        ctor.armed = false;
        return;
      }
      super.send(data);
    }
  } as never;
}

it('a subscribe whose frame was lost with its socket gets its snapshot after the reconnect', async () => {
  const workspace = uniqueScope('acme');
  const login = await loginAt(workspace);
  const browser = new Browser();
  const Dropping = droppingNextCall(browser.WebSocket);
  using editor = new EditorClient({
    instanceName: `${login.sub}.tab1`,
    baseUrl: login.baseUrl,
    refresh: login.refresh,
    fetch: browser.fetch,
    WebSocket: Dropping,
  });
  await vi.waitFor(() => expect(editor.connectionState).toBe('connected'), { timeout: 10000 });
  const documentId = crypto.randomUUID();
  await editor.createDocument(documentId);

  const seen: string[] = [];
  Dropping.armed = true;
  editor.openDocument(documentId, { onContentUpdate: (content) => seen.push(content) });
  await vi.waitFor(() => expect(Dropping.armed).toBe(false)); // the frame was lost
  const host = env.WORKSPACE_DO.getByName(workspace);
  await runInDurableObject(host, (_instance: unknown, ctx: DurableObjectState) => {
    for (const ws of ctx.getWebSockets(`${workspace}/${login.sub}.tab1`)) ws.close(4000, 'the socket died under the frame');
  });

  // MUTATION: drop the re-send on reconnect, and the snapshot never arrives.
  await vi.waitFor(() => expect(seen).toEqual(['']), { timeout: 10000 });
}, 20_000);

it('every reconnect re-subscribes an open document, one already answered included', async () => {
  const workspace = uniqueScope('acme');
  const login = await loginAt(workspace);
  const browser = new Browser();
  using editor = new EditorClient({
    instanceName: `${login.sub}.tab1`,
    baseUrl: login.baseUrl,
    refresh: login.refresh,
    fetch: browser.fetch,
    WebSocket: browser.WebSocket,
  });
  await vi.waitFor(() => expect(editor.connectionState).toBe('connected'), { timeout: 10000 });
  const documentId = crypto.randomUUID();
  await editor.createDocument(documentId);

  const seen: string[] = [];
  editor.openDocument(documentId, { onContentUpdate: (content) => seen.push(content) });
  await vi.waitFor(() => expect(seen).toEqual(['']), { timeout: 10000 });

  // The socket drops and comes back inside the grace period.
  const host = env.WORKSPACE_DO.getByName(workspace);
  await runInDurableObject(host, (_instance: unknown, ctx: DurableObjectState) => {
    for (const ws of ctx.getWebSockets()) ws.close(4000, 'the network dropped');
  });

  // MUTATION: send again only the documents still waiting for their snapshot, and no second
  // snapshot arrives.
  await vi.waitFor(() => expect(seen).toEqual(['', '']), { timeout: 10000 });
}, 20_000);

it('a document opened before the first connection gets one snapshot, from that connection', async () => {
  const workspace = uniqueScope('acme');
  const login = await loginAt(workspace);
  const browser = new Browser();
  const config = { baseUrl: login.baseUrl, refresh: login.refresh, fetch: browser.fetch, WebSocket: browser.WebSocket };
  using creator = new EditorClient({ ...config, instanceName: `${login.sub}.tab1` });
  const documentId = crypto.randomUUID();
  await creator.createDocument(documentId);

  // A second tab opens the document before its socket is accepted.
  using editor = new EditorClient({ ...config, instanceName: `${login.sub}.tab2` });
  const seen: string[] = [];
  editor.openDocument(documentId, { onContentUpdate: (content) => seen.push(content) });
  expect(editor.connectionState).not.toBe('connected');

  // MUTATIONS: subscribe in `openDocument` whatever the state, and the queued subscribe and the
  // connection's own both answer. Skip the loop on the first connection, and none does.
  await vi.waitFor(() => expect(seen.length, 'the first connection must subscribe a document opened before it').toBeGreaterThan(0),
    { timeout: 10000 });
  await editor.fetchContent(documentId); // a round trip sent after both subscribes would have been
  expect(seen, 'a document opened before the first connection must be subscribed once').toEqual(['']);
}, 20_000);
