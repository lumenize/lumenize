/**
 * `client.resources.files.upload` against the real Worker route and a real Star's tickets, for the
 * two answers a running system cannot be made to give: a `PUT` whose bytes were stored but whose
 * `201` was lost, and a `409` for bytes that are not this upload's.
 *
 * Why this lane: each case needs a `fetch` that drops one answer or stores other bytes first, which
 * no page does. The `/live` scenario `file-roundtrip` uploads and reads a real picture end to end.
 * workerd has no `createImageBitmap`, so no upload here draws a display copy.
 */
import { describe, it, expect, vi } from 'vitest';
import { Browser } from '@lumenize/testing';
import type { Star } from '@lumenize/nebula';
import { fileTicketAuthorization, ROOT_NODE_ID } from '@lumenize/resources';
import type { FileTicketsAnswer, FileTicketsRequest } from '@lumenize/resources';
import { pageOf, uniqueGalaxyScope, universeAdminClient } from '../../test-helpers';
import { NebulaClientTest } from './index';

const TYPES = 'interface Entry { text: string; photos: _File[]; }';
type Fetch = typeof fetch;

/**
 * A `.dev` Star with an ontology holding a `_File[]` field, and an admin whose Client sends every
 * request through `intercept`, which is handed the page's real `fetch`.
 */
async function setup(intercept: (real: Fetch, input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) {
  const { galaxy, dev } = uniqueGalaxyScope();
  const browser = new Browser();
  const real = browser.context(pageOf(dev)).fetch as Fetch;
  const { client } = await universeAdminClient(NebulaClientTest, browser, galaxy, dev, 'upload-admin@example.com', 'v1', {
    fetch: ((input: RequestInfo | URL, init?: RequestInit) => intercept(real, input, init)) as Fetch,
  });
  client.callStarInstallOntology(dev, { version: 'v1', types: TYPES });
  await vi.waitFor(() => { expect(client.callCompleted).toBe(true); });
  const tickets = (request: FileTicketsRequest) =>
    client.lmz.callAsync('STAR', dev, client.ctn<Star>().resources.files.tickets('v1', request)) as Promise<FileTicketsAnswer>;
  return { client, dev, real, tickets };
}

const isFilePut = (input: RequestInfo | URL, init?: RequestInit) =>
  init?.method === 'PUT' && String(input).includes('/files/');

describe('files.upload', () => {
  // Mutation: drop the resend after a `PUT` with no answer → upload rejects with NetworkError.
  // Mutation: resolve no `409` → upload rejects on the resend's 409.
  it('resolves when its first PUT stored the bytes and lost its answer, and the bytes are the upload\'s', async () => {
    let dropped = 0;
    const { client, dev, real, tickets } = await setup(async (realFetch, input, init) => {
      if (isFilePut(input, init) && dropped === 0) {
        dropped++;
        await realFetch(input, init);
        throw new TypeError('the connection dropped before the answer arrived');
      }
      return realFetch(input, init);
    });
    const bytes = new TextEncoder().encode('the first bytes, stored once');
    const file = await client.resources.files.upload(new File([bytes], 'notes.txt', { type: 'text/plain' }), { nodeId: ROOT_NODE_ID });
    expect(dropped).toBe(1);
    expect(file).toEqual({ id: file.id, name: 'notes.txt', type: 'text/plain', size: bytes.byteLength });
    const entry = crypto.randomUUID();
    await client.resources.transaction({ [entry]: { op: 'create', typeName: 'Entry', nodeId: ROOT_NODE_ID, value: { text: 'a', photos: [file] } } });
    const read = (await tickets({ reads: [{ resourceId: entry, fileId: file.id }] })).reads[0] as { ticket: string };
    const res = await real(`${pageOf(dev)}/files/${file.id}`, { headers: { Authorization: fileTicketAuthorization(read.ticket) } });
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
    client[Symbol.dispose]();
  });

  // Mutation: resolve every `409` → upload resolves with a value whose bytes are someone else's.
  it('rejects when the id already holds other bytes, with the Worker\'s code and status', async () => {
    const other = new TextEncoder().encode('other bytes, of another length entirely');
    let tickets!: (request: FileTicketsRequest) => Promise<FileTicketsAnswer>;
    const { client, tickets: t } = await setup(async (realFetch, input, init) => {
      if (isFilePut(input, init)) {
        const id = new URL(String(input)).pathname.split('/').pop()!;
        const ticket = ((await tickets({ stores: [{ nodeId: ROOT_NODE_ID, fileId: id, size: other.byteLength }] })).stores[0] as { ticket: string }).ticket;
        expect((await realFetch(input, { method: 'PUT', body: other as BodyInit, headers: { Authorization: fileTicketAuthorization(ticket) } })).status).toBe(201);
      }
      return realFetch(input, init);
    });
    tickets = t;
    const refusal = await client.resources.files.upload(new Blob(['mine']), { nodeId: ROOT_NODE_ID }).then(
      (value) => { throw new Error(`an upload onto other bytes resolved: ${JSON.stringify(value)}`); },
      (error: Error & { code?: string; status?: number; retryable?: boolean }) => error,
    );
    expect([refusal.name, refusal.code, refusal.status, refusal.retryable]).toEqual(['InvalidArgumentError', 'already_stored', 409, undefined]);
    client[Symbol.dispose]();
  });

  // Mutation: drop the size check → the call asks for a ticket, and the Star's refusal arrives instead.
  it('refuses a file over the largest size before it asks for a ticket', async () => {
    let sent = 0;
    const { client } = await setup((realFetch, input, init) => { if (String(input).includes('/files/')) sent++; return realFetch(input, init); });
    const huge = new Blob([new Uint8Array(25 * 1024 * 1024 + 1)]);
    const refusal = await client.resources.files.upload(huge, { nodeId: ROOT_NODE_ID }).then(() => undefined, (e: Error & { retryable?: boolean }) => e);
    expect([refusal?.name, refusal?.retryable]).toEqual(['QuotaExceededError', undefined]);
    expect(sent).toBe(0);
    client[Symbol.dispose]();
  });
});

describe('files.url', () => {
  // Why this lane: the limb needs a `fetchAfter` that never settles, held while the abort lands,
  // and a count of the `GET`s the page sent. `file-image-shows` drives the component that passes
  // both, and a real lapse of the ticket, on a running stack.
  // Mutation: ignore `fetchAfter` → the GET is sent before the abort.
  // Mutation: drop the abort race on the wait → the call never settles, and the test times out.
  it('fetches nothing until fetchAfter settles, and an abort meanwhile rejects with AbortError', async () => {
    let gets = 0;
    const { client } = await setup((realFetch, input, init) => {
      if (String(input).includes('/files/') && init?.method === 'GET') gets++;
      return realFetch(input, init);
    });
    const file = await client.resources.files.upload(new Blob(['a picture, say'], { type: 'image/png' }), { nodeId: ROOT_NODE_ID });
    const entry = crypto.randomUUID();
    await client.resources.transaction({ [entry]: { op: 'create', typeName: 'Entry', nodeId: ROOT_NODE_ID, value: { text: 'a', photos: [file] } } });
    let seen!: () => void;
    const fetchAfter = new Promise<void>((resolve) => { seen = resolve; });
    const held = new AbortController();
    const waiting = client.resources.files.url(entry, file, { fetchAfter, signal: held.signal }).then(() => 'resolved', (e: Error) => e.name);
    await new Promise((r) => setTimeout(r, 500));
    expect(gets, 'the GETs sent before fetchAfter settled').toBe(0);
    held.abort();
    expect(await waiting).toBe('AbortError');
    // A second call on the same promise fetches once it settles. Its answer is not read: workerd may
    // not make a `blob:` address, which only a page needs.
    const shown = client.resources.files.url(entry, file, { fetchAfter }).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 300));
    expect(gets, 'the GETs sent before fetchAfter settled').toBe(0);
    seen();
    await shown;
    expect(gets, 'the GETs sent once fetchAfter settled').toBe(1);
    client[Symbol.dispose]();
  });
});
